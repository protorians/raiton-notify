import {randomUUID} from "node:crypto"
import type {
  CapabilityId,
  ChannelType,
  Delivery,
  DeliveryEventInput,
  Notification,
  NotificationStatus,
  NotifyAdapter,
  NotifyConfig,
  NotifyEventContext,
  RecipientSuppression,
  SendInput,
  SendResult,
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import {assertAnyCapability, assertCapability} from "../capabilities.ts"
import type {NotifyAuditService} from "./audit.ts"
import type {ChannelService} from "./channels.ts"
import type {NotifyHookRegistry} from "./hooks.ts"
import type {PreferenceService} from "./preferences.ts"
import type {TemplateService} from "./templates.ts"

export interface NotificationServiceDeps {
  audit: NotifyAuditService
  channels: ChannelService
  hooks: NotifyHookRegistry
  preferences: PreferenceService
  templates: TemplateService
  now: () => number
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
  observe?: (metric: string, value: number, tags?: Record<string, string>) => void | Promise<void>
}

const CAPABILITY_CHANNEL: Record<ChannelType, CapabilityId> = {
  email: "email",
  sms: "sms",
  push: "push",
  "in-app": "in-app",
}

const CHANNEL_TYPES: ChannelType[] = ["email", "sms", "push", "in-app"]

export class NotificationService {
  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly deps: NotificationServiceDeps,
  ) {}

  private requireTenant(tenantId?: string): void {
    if (this.config.mode === "multi" && !tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {surface: "notifications"})
    }
  }

  async send(input: SendInput): Promise<SendResult> {
    this.requireTenant(input.tenantId)
    if (!input.userId?.trim()) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_UNDELIVERABLE, {field: "userId"})
    if (!input.recipient?.trim()) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_UNDELIVERABLE, {field: "recipient"})
    if (!input.category?.trim()) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_UNDELIVERABLE, {field: "category"})
    if (input.template) {
      assertCapability(this.config, "templates", {surface: "service", operation: "notify.send"})
    }

    const requested = [...new Set(input.channels ?? this.config.defaultChannels)]
    for (const channel of requested) {
      if (!CHANNEL_TYPES.includes(channel)) {
        throw new NotifyError(NOTIFY_ERRORS.CHANNEL_UNKNOWN, {channel})
      }
    }
    if (requested.length === 0) {
      throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_UNDELIVERABLE, {field: "channels"})
    }
    assertAnyCapability(
      this.config,
      requested.map(channel => CAPABILITY_CHANNEL[channel]),
      {surface: "service", operation: "notify.send"},
    )
    const enabled = requested.filter(channel => this.config.capabilities.includes(CAPABILITY_CHANNEL[channel]))
    if (enabled.length === 0) {
      throw new NotifyError(NOTIFY_ERRORS.CAPABILITY_DISABLED, {
        capabilities: requested.map(channel => CAPABILITY_CHANNEL[channel]),
        surface: "service",
      })
    }
    const now = new Date(this.deps.now()).toISOString()
    const context: NotifyEventContext = {
      tenantId: input.tenantId,
      actorId: input.actor?.actorId,
      correlationId: input.actor?.correlationId,
    }

    // Preferences are frozen before rendering and before any provider call.
    const frozenPreferences: Record<string, unknown> = {}
    const allowed: Array<{channel: ChannelType; locale: string}> = []
    const skipped: Array<{channel: ChannelType; reason: string}> = []
    for (const channel of enabled) {
      const decision = await this.deps.preferences.decide({
        userId: input.userId,
        channel,
        category: input.category,
        organizationId: input.organizationId,
        tenantId: input.tenantId,
        priority: input.priority,
        at: input.at,
      })
      frozenPreferences[channel] = decision.frozen
      if (!decision.allowed) {
        skipped.push({channel, reason: decision.reason})
        continue
      }
      const suppressed = await this.adapter.findSuppression({
        channel,
        recipient: input.recipient,
        tenantId: input.tenantId,
      })
      if (suppressed) {
        skipped.push({channel, reason: "recipient-suppressed"})
        continue
      }
      allowed.push({channel, locale: decision.locale})
    }

    const locale = input.locale
      ?? allowed[0]?.locale
      ?? (skipped[0] ? String((frozenPreferences[skipped[0].channel] as any)?.locale ?? this.config.defaultLocale) : this.config.defaultLocale)

    let rendered
    if (input.template) {
      rendered = await this.deps.templates.render(input.template, {
        version: input.version,
        locale,
        variables: input.data ?? {},
      }, input.tenantId)
    } else {
      const body = String(input.data?.body ?? input.data?.message ?? "")
      if (!body.trim()) {
        throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_NOT_FOUND, {
          hint: "Fournissez un template ou data.body/message.",
        })
      }
      rendered = {
        template: "inline",
        version: "0",
        subject: input.data?.subject ? String(input.data.subject) : undefined,
        body,
        locale,
        missing: [],
        deprecated: false,
      }
    }

    const notification: Notification = {
      id: randomUUID(),
      tenantId: input.tenantId,
      organizationId: input.organizationId,
      userId: input.userId,
      recipient: input.recipient,
      category: input.category,
      priority: input.priority ?? "normal",
      channels: enabled,
      locale: rendered.locale,
      data: input.data ?? {},
      templateName: input.template,
      templateVersion: rendered.version,
      status: "queued",
      frozenPreferences,
      createdAt: now,
      updatedAt: now,
    }
    await this.adapter.saveNotification(notification)
    await this.deps.emit("NotifyQueued", {
      notificationId: notification.id,
      userId: notification.userId,
      category: notification.category,
      channels: notification.channels,
      priority: notification.priority,
    }, context)

    const deliveries: Delivery[] = []
    for (const entry of skipped) {
      deliveries.push(await this.recordDelivery(notification, entry.channel, "skipped", 0, entry.reason, undefined, undefined, context))
    }

    if (allowed.length === 0) {
      notification.status = "undeliverable"
      notification.updatedAt = new Date(this.deps.now()).toISOString()
      await this.adapter.saveNotification(notification)
      await this.deps.audit.record({
        action: "notification.undeliverable",
        resource: "notification",
        resourceId: notification.id,
        outcome: "denied",
        context,
        detail: {
          userId: input.userId,
          category: input.category,
          channels: enabled,
          frozen: frozenPreferences,
        },
      })
      await this.deps.emit("NotifyUndeliverable", {
        notificationId: notification.id,
        userId: input.userId,
        reason: "no-authorized-channel",
      }, context)
      return {notification, deliveries, rendered, status: "undeliverable", reason: "no-authorized-channel"}
    }

    let successes = 0
    let failures = 0
    let skippedOnly = 0
    for (const entry of allowed) {
      const attempted = await this.attempt(notification, rendered, entry.channel, entry.locale, input, context)
      deliveries.push(...attempted)
      if (attempted.some(delivery => delivery.status === "sent" || delivery.status === "delivered")) successes += 1
      else if (attempted.some(delivery => delivery.status === "failed")) failures += 1
      else skippedOnly += 1
    }

    const hasFailedDelivery = deliveries.some(delivery => delivery.status === "failed")
    const status: NotificationStatus = successes === 0 && failures === 0 && skippedOnly > 0
      ? "undeliverable"
      : failures === 0 && !hasFailedDelivery
        ? (deliveries.every(delivery => delivery.status === "delivered" || delivery.status === "skipped") ? "delivered" : "sent")
        : successes === 0
          ? "failed"
          : "partial"
    notification.status = status
    notification.updatedAt = new Date(this.deps.now()).toISOString()
    await this.adapter.saveNotification(notification)
    await this.deps.audit.record({
      action: "notification.send",
      resource: "notification",
      resourceId: notification.id,
      outcome: status === "failed" ? "failure" : status === "undeliverable" ? "denied" : "success",
      context,
      detail: {
        userId: input.userId,
        category: input.category,
        channels: allowed.map(item => item.channel),
        status,
        frozen: frozenPreferences,
      },
    })
    if (status === "failed") {
      await this.deps.emit("NotifyFailed", {
        notificationId: notification.id,
        channel: allowed.map(item => item.channel).join(","),
        attempts: Math.max(...deliveries.map(delivery => delivery.attempt), this.config.retry.attempts),
        error: "all-channels-failed",
      }, context)
    }
    return {
      notification,
      deliveries,
      rendered,
      status,
      ...(status === "undeliverable" ? {reason: "recipient-suppressed"} : {}),
    }
  }

  async get(id: string, tenantId?: string): Promise<Notification> {
    assertAnyCapability(this.config, ["email", "sms", "push", "in-app"], {surface: "service", operation: "notify.get"})
    this.requireTenant(tenantId)
    const notification = await this.adapter.getNotification(id)
    if (!notification) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_NOT_FOUND, {notificationId: id})
    if (tenantId !== undefined && notification.tenantId !== tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {notificationId: id})
    }
    return notification
  }

  async list(filter: Parameters<NotifyAdapter["listNotifications"]>[0] = {}): Promise<Notification[]> {
    assertAnyCapability(this.config, ["email", "sms", "push", "in-app"], {surface: "service", operation: "notify.list"})
    this.requireTenant(filter.tenantId)
    return this.adapter.listNotifications(filter)
  }

  async deliveries(notificationId: string, tenantId?: string): Promise<Delivery[]> {
    await this.get(notificationId, tenantId)
    return this.adapter.listDeliveries({notificationId, tenantId})
  }

  async recordDeliveryEvent(input: DeliveryEventInput): Promise<Delivery> {
    assertAnyCapability(this.config, ["email", "sms", "push", "in-app"], {surface: "service", operation: "notify.delivery.record"})
    this.requireTenant(input.tenantId)
    let delivery: Delivery | null = null
    if (input.deliveryId) {
      delivery = await this.adapter.getDelivery(input.deliveryId)
    } else if (input.notificationId) {
      delivery = (await this.adapter.listDeliveries({
        notificationId: input.notificationId,
        channel: input.channel,
        tenantId: input.tenantId,
      })).at(-1) ?? null
    }
    if (!delivery) throw new NotifyError(NOTIFY_ERRORS.DELIVERY_NOT_FOUND, {deliveryId: input.deliveryId})
    if (input.tenantId !== undefined && delivery.tenantId !== input.tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {deliveryId: delivery.id})
    }
    const updated: Delivery = {
      ...delivery,
      status: input.status,
      externalId: input.externalId ?? delivery.externalId,
      error: input.error ?? delivery.error,
      updatedAt: new Date(this.deps.now()).toISOString(),
    }
    await this.adapter.saveDelivery(updated)

    const notification = await this.adapter.getNotification(delivery.notificationId)
    if (notification) {
      const all = await this.adapter.listDeliveries({notificationId: notification.id})
      const status: NotificationStatus = all.every(item => item.status === "delivered")
        ? "delivered"
        : all.some(item => item.status === "sent" || item.status === "delivered")
          ? "partial"
          : all.some(item => item.status === "failed" || item.status === "bounced" || item.status === "complained")
            ? "failed"
            : notification.status
      await this.adapter.saveNotification({...notification, status, updatedAt: new Date(this.deps.now()).toISOString()})
      const context = {tenantId: updated.tenantId}
      if (updated.status === "delivered") {
        await this.deps.emit("NotifyDelivered", {
          notificationId: notification.id,
          deliveryId: updated.id,
          channel: updated.channel,
          status: updated.status,
        }, context)
      } else if (updated.status === "bounced") {
        await this.deps.emit("NotifyBounced", {
          notificationId: notification.id,
          deliveryId: updated.id,
          channel: updated.channel,
          status: updated.status,
          error: updated.error,
        }, context)
      } else if (updated.status === "complained") {
        await this.deps.emit("NotifyComplained", {
          notificationId: notification.id,
          deliveryId: updated.id,
          channel: updated.channel,
          status: updated.status,
          error: updated.error,
        }, context)
      } else if (updated.status === "failed") {
        await this.deps.emit("NotifyFailed", {
          notificationId: notification.id,
          deliveryId: updated.id,
          channel: updated.channel,
          attempts: updated.attempt,
          error: updated.error ?? "delivery-failed",
        }, context)
      }
      if (updated.status === "bounced" || updated.status === "complained") {
        await this.suppressRecipient(updated.channel, notification.recipient, updated.tenantId, updated.error ?? updated.status, context)
      }
    }
    return updated
  }

  private async suppressRecipient(
    channel: ChannelType,
    recipient: string,
    tenantId: string | undefined,
    reason: string,
    context: NotifyEventContext,
  ): Promise<RecipientSuppression> {
    const existing = await this.adapter.findSuppression({channel, recipient, tenantId})
    const now = new Date(this.deps.now()).toISOString()
    const suppression: RecipientSuppression = {
      id: existing?.id ?? randomUUID(),
      tenantId,
      channel,
      recipient,
      reason,
      permanent: true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await this.adapter.saveSuppression(suppression)
    await this.deps.audit.record({
      action: "recipient.suppress",
      resource: "suppression",
      resourceId: suppression.id,
      outcome: "success",
      context,
      detail: {channel, reason},
    })
    await this.deps.emit("NotifyRecipientSuppressed", {
      suppressionId: suppression.id,
      channel,
      reason,
    }, context)
    return suppression
  }

  private async attempt(
    notification: Notification,
    rendered: {subject?: string; body: string; locale: string},
    channel: ChannelType,
    locale: string,
    input: SendInput,
    context: NotifyEventContext,
  ): Promise<Delivery[]> {
    const results: Delivery[] = []
    const chain = await this.fallbackChain(channel, notification.tenantId)
    for (const candidate of chain) {
      if (!this.config.capabilities.includes(CAPABILITY_CHANNEL[candidate])) continue
      const record = await this.deps.channels.getChannel(candidate, notification.tenantId).catch(() => null)
      if (record && !record.enabled) {
        results.push(await this.recordDelivery(notification, candidate, "skipped", 0, "channel-disabled", undefined, undefined, context))
        continue
      }
      if (!record && !this.config.channels[candidate]?.enabled) {
        results.push(await this.recordDelivery(notification, candidate, "skipped", 0, "channel-disabled", undefined, undefined, context))
        continue
      }
      if (candidate !== channel && !notification.channels.includes(candidate)) {
        const decision = await this.deps.preferences.decide({
          userId: input.userId,
          channel: candidate,
          category: input.category,
          organizationId: input.organizationId,
          tenantId: input.tenantId,
          priority: input.priority,
          at: input.at,
        })
        if (!decision.allowed) {
          results.push(await this.recordDelivery(notification, candidate, "skipped", 0, decision.reason, undefined, undefined, context))
          continue
        }
      }
      const suppressed = await this.adapter.findSuppression({
        channel: candidate,
        recipient: notification.recipient,
        tenantId: notification.tenantId,
      })
      if (suppressed) {
        results.push(await this.recordDelivery(notification, candidate, "skipped", 0, "recipient-suppressed", undefined, undefined, context))
        continue
      }
      let result
      try {
        result = await this.deps.channels.send(candidate, {
          notificationId: notification.id,
          tenantId: notification.tenantId,
          channel: candidate,
          to: notification.recipient,
          subject: rendered.subject,
          body: rendered.body,
          data: notification.data,
          locale,
        })
      } catch (error: any) {
        if (error instanceof NotifyError && (error.code === NOTIFY_ERRORS.RATE_LIMITED.code || error.code === NOTIFY_ERRORS.BUDGET_EXCEEDED.code)) {
          throw error
        }
        result = {ok: false, error: error?.code ?? error?.message ?? "provider-failed", attempts: 1}
      }
      const delivery = await this.recordDelivery(
        notification,
        candidate,
        result.ok ? (candidate === "in-app" ? "delivered" : "sent") : "failed",
        result.attempts ?? 1,
        result.error,
        result.externalId,
        result.cost,
        context,
      )
      results.push(delivery)
      await this.deps.observe?.("notify.delivery", 1, {
        channel: candidate,
        status: delivery.status,
        ...(notification.tenantId ? {tenantId: notification.tenantId} : {}),
      })
      if (result.cost !== undefined) {
        await this.deps.observe?.("notify.cost", result.cost, {
          channel: candidate,
          provider: delivery.provider,
          ...(notification.tenantId ? {tenantId: notification.tenantId} : {}),
        })
      }
      if (result.ok) {
        await this.deps.emit("NotifySent", {
          notificationId: notification.id,
          deliveryId: delivery.id,
          channel: candidate,
          provider: delivery.provider,
          externalId: result.externalId,
          attempt: delivery.attempt,
        }, context)
        if (candidate === "in-app") {
          await this.deps.emit("NotifyDelivered", {
            notificationId: notification.id,
            deliveryId: delivery.id,
            channel: candidate,
            status: "delivered",
          }, context)
          await this.deps.hooks.publishRealtime({
            userId: notification.userId,
            tenantId: notification.tenantId,
            notification,
          })
        }
        return results
      }
      await this.deps.emit("NotifyFailed", {
        notificationId: notification.id,
        deliveryId: delivery.id,
        channel: candidate,
        attempts: delivery.attempt,
        error: result.error ?? "provider-failed",
      }, context)
    }
    return results
  }

  private async fallbackChain(start: ChannelType, tenantId?: string): Promise<ChannelType[]> {
    const chain: ChannelType[] = []
    const queue: ChannelType[] = [start]
    const seen = new Set<ChannelType>()
    while (queue.length > 0) {
      const current = queue.shift()!
      if (seen.has(current)) continue
      seen.add(current)
      chain.push(current)
      const stored = await this.deps.channels.getChannel(current, tenantId).catch(() => null)
      const fallback = stored?.fallback ?? this.config.channels[current]?.fallback ?? []
      for (const next of fallback) {
        if (CHANNEL_TYPES.includes(next)) queue.push(next)
      }
    }
    return chain
  }

  private async recordDelivery(
    notification: Notification,
    channel: ChannelType,
    status: Delivery["status"],
    attempt: number,
    error: string | undefined,
    externalId: string | undefined,
    cost: number | undefined,
    context: NotifyEventContext,
  ): Promise<Delivery> {
    const now = new Date(this.deps.now()).toISOString()
    const channelConfig = this.config.channels[channel]
    const delivery: Delivery = {
      id: randomUUID(),
      tenantId: notification.tenantId,
      notificationId: notification.id,
      channel,
      provider: channelConfig?.provider ?? "unknown",
      status,
      attempt,
      error,
      externalId,
      ...(cost !== undefined ? {cost} : {}),
      createdAt: now,
      updatedAt: now,
    }
    await this.adapter.saveDelivery(delivery)
    void context
    return delivery
  }
}
