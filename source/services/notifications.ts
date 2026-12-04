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
  SendInput,
  SendResult,
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import type {NotifyAuditService} from "./audit.ts"
import type {ChannelService} from "./channels.ts"
import type {PreferenceService} from "./preferences.ts"
import type {TemplateService} from "./templates.ts"

export interface NotificationServiceDeps {
  audit: NotifyAuditService
  channels: ChannelService
  preferences: PreferenceService
  templates: TemplateService
  now: () => number
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
}

const CAPABILITY_CHANNEL: Record<ChannelType, CapabilityId> = {
  email: "email",
  sms: "sms",
  push: "push",
  "in-app": "in-app",
}

export class NotificationService {
  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly deps: NotificationServiceDeps,
  ) {}

  async send(input: SendInput): Promise<SendResult> {
    if (!input.userId?.trim()) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_UNDELIVERABLE, {field: "userId"})
    if (!input.recipient?.trim()) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_UNDELIVERABLE, {field: "recipient"})
    if (!input.category?.trim()) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_UNDELIVERABLE, {field: "category"})

    const requested = [...new Set(input.channels ?? this.config.defaultChannels)]
    const enabled = requested.filter(channel => this.config.capabilities.includes(CAPABILITY_CHANNEL[channel]))
    const now = new Date(this.deps.now()).toISOString()
    const context: NotifyEventContext = {
      tenantId: input.tenantId,
      actorId: input.actor?.actorId,
      correlationId: input.actor?.correlationId,
    }

    let rendered
    if (input.template) {
      rendered = await this.deps.templates.render(input.template, {
        version: input.version,
        locale: input.locale,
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
        locale: input.locale ?? this.config.defaultLocale,
        missing: [],
        deprecated: false,
      }
    }

    const notification: Notification = {
      id: randomUUID(),
      tenantId: input.tenantId,
      userId: input.userId,
      recipient: input.recipient,
      category: input.category,
      priority: input.priority ?? "normal",
      channels: enabled,
      locale: rendered.locale,
      data: input.data ?? {},
      templateId: undefined,
      templateName: input.template,
      templateVersion: rendered.version,
      status: "queued",
      frozenPreferences: {},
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
    const allowed: Array<{channel: ChannelType; locale: string}> = []
    for (const channel of enabled) {
      const decision = await this.deps.preferences.decide({
        userId: input.userId,
        channel,
        category: input.category,
        tenantId: input.tenantId,
        priority: input.priority,
        at: input.at,
      })
      notification.frozenPreferences = {...notification.frozenPreferences, [channel]: decision.frozen}
      if (decision.allowed) {
        allowed.push({channel, locale: decision.locale})
      } else {
        deliveries.push(await this.recordDelivery(notification, channel, "skipped", 0, decision.reason, undefined, context))
      }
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
        detail: {userId: input.userId, category: input.category, channels: enabled},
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
    for (const entry of allowed) {
      const attempted = await this.attempt(notification, rendered, entry.channel, entry.locale, input, context)
      deliveries.push(...attempted)
      if (attempted.some(delivery => delivery.status === "sent" || delivery.status === "delivered")) successes += 1
      else failures += 1
    }

    const status: NotificationStatus = failures === 0
      ? (deliveries.every(delivery => delivery.status === "delivered") ? "delivered" : "sent")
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
      outcome: status === "failed" ? "failure" : "success",
      context,
      detail: {userId: input.userId, category: input.category, channels: allowed.map(item => item.channel), status},
    })
    if (status === "failed") {
      await this.deps.emit("NotifyFailed", {
        notificationId: notification.id,
        channel: allowed.map(item => item.channel).join(","),
        attempts: this.config.retry.attempts,
        error: "all-channels-failed",
      }, context)
    }
    return {notification, deliveries, rendered, status}
  }

  async get(id: string, tenantId?: string): Promise<Notification> {
    const notification = await this.adapter.getNotification(id)
    if (!notification) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_NOT_FOUND, {notificationId: id})
    if (tenantId !== undefined && notification.tenantId !== tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {notificationId: id})
    }
    return notification
  }

  async list(filter: Parameters<NotifyAdapter["listNotifications"]>[0] = {}): Promise<Notification[]> {
    return this.adapter.listNotifications(filter)
  }

  async deliveries(notificationId: string, tenantId?: string): Promise<Delivery[]> {
    await this.get(notificationId, tenantId)
    return this.adapter.listDeliveries({notificationId, tenantId})
  }

  async recordDeliveryEvent(input: DeliveryEventInput): Promise<Delivery> {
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
        : all.some(item => item.status === "bounced" || item.status === "complained")
          ? "failed"
          : notification.status
      await this.adapter.saveNotification({...notification, status, updatedAt: new Date(this.deps.now()).toISOString()})
      await this.deps.emit("NotifyDelivered", {
        notificationId: notification.id,
        deliveryId: updated.id,
        channel: updated.channel,
        status: updated.status,
      }, {tenantId: updated.tenantId})
    }
    return updated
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
    const fallback = this.config.channels[channel].fallback
    const chain = [channel, ...fallback]
    for (const candidate of chain) {
      if (!notification.channels.includes(candidate) && candidate !== channel) {
        const decision = await this.deps.preferences.decide({
          userId: input.userId,
          channel: candidate,
          category: input.category,
          tenantId: input.tenantId,
          priority: input.priority,
          at: input.at,
        })
        if (!decision.allowed) continue
      }
      const result = await this.deps.channels.send(candidate, {
        notificationId: notification.id,
        channel: candidate,
        to: notification.recipient,
        subject: rendered.subject,
        body: rendered.body,
        data: notification.data,
        locale,
      })
      const delivery = await this.recordDelivery(
        notification,
        candidate,
        result.ok ? (candidate === "in-app" ? "delivered" : "sent") : "failed",
        1,
        result.error,
        result.externalId,
        context,
      )
      results.push(delivery)
      if (result.ok) {
        await this.deps.emit("NotifySent", {
          notificationId: notification.id,
          deliveryId: delivery.id,
          channel: candidate,
          provider: delivery.provider,
          externalId: result.externalId,
          attempt: 1,
        }, context)
        if (candidate === "in-app") {
          await this.deps.emit("NotifyDelivered", {
            notificationId: notification.id,
            deliveryId: delivery.id,
            channel: candidate,
            status: "delivered",
          }, context)
        }
        return results
      }
      await this.deps.emit("NotifyFailed", {
        notificationId: notification.id,
        deliveryId: delivery.id,
        channel: candidate,
        attempts: this.config.retry.attempts,
        error: result.error ?? "provider-failed",
      }, context)
    }
    return results
  }

  private async recordDelivery(
    notification: Notification,
    channel: ChannelType,
    status: Delivery["status"],
    attempt: number,
    error: string | undefined,
    externalId: string | undefined,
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
      createdAt: now,
      updatedAt: now,
    }
    await this.adapter.saveDelivery(delivery)
    return delivery
  }
}
