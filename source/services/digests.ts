import {randomUUID} from "node:crypto"
import type {
  Digest,
  DigestInput,
  NotifyAdapter,
  NotifyConfig,
  NotifyEventContext,
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import {assertCapability} from "../capabilities.ts"
import type {NotifyAuditService} from "./audit.ts"
import type {NotifyHookRegistry} from "./hooks.ts"
import type {PreferenceService} from "./preferences.ts"

export interface DigestServiceDeps {
  audit: NotifyAuditService
  hooks?: NotifyHookRegistry
  preferences?: PreferenceService
  now: () => number
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
}

export class DigestService {
  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly deps: DigestServiceDeps,
  ) {}

  private requireTenant(tenantId?: string): void {
    if (this.config.mode === "multi" && !tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {surface: "digests"})
    }
  }

  async create(input: DigestInput): Promise<Digest> {
    assertCapability(this.config, "digests", {surface: "service", operation: "digest.create"})
    this.requireTenant(input.tenantId)
    if (!input.userId?.trim() || !input.category?.trim()) {
      throw new NotifyError(NOTIFY_ERRORS.DIGEST_INVALID, {field: "userId/category"})
    }
    const now = this.deps.now()
    const windowEnd = input.windowEnd ?? new Date(now).toISOString()
    const windowStart = input.windowStart
      ?? new Date(now - this.config.digests.windowMinutes * 60_000).toISOString()
    if (!Number.isFinite(Date.parse(windowStart)) || !Number.isFinite(Date.parse(windowEnd)) || Date.parse(windowStart) >= Date.parse(windowEnd)) {
      throw new NotifyError(NOTIFY_ERRORS.DIGEST_INVALID, {field: "window", windowStart, windowEnd})
    }
    const existing = (await this.adapter.listDigests({tenantId: input.tenantId, userId: input.userId}))
      .find(digest =>
        digest.category === input.category
        && digest.windowStart === windowStart
        && digest.windowEnd === windowEnd
        && digest.status !== "cancelled")
    if (existing) return existing
    const notifications = (await this.adapter.listNotifications({
      tenantId: input.tenantId,
      userId: input.userId,
      category: input.category,
    })).filter(notification =>
      notification.createdAt >= windowStart
      && notification.createdAt <= windowEnd
      && notification.status !== "cancelled"
      && notification.status !== "undeliverable")
      .slice(0, this.config.digests.maxItems)
    const defaults = await this.deps.hooks?.organizationDefaults({
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })
    const timeZone = input.timeZone ?? defaults?.timeZone ?? this.config.quietHours.timeZone
    const locale = input.locale ?? defaults?.locale ?? this.config.defaultLocale
    const nowIso = new Date(now).toISOString()
    const digest: Digest = {
      id: randomUUID(),
      tenantId: input.tenantId,
      organizationId: input.organizationId,
      userId: input.userId,
      category: input.category,
      windowStart,
      windowEnd,
      timeZone,
      locale,
      status: notifications.length === 0 ? "empty" : "pending",
      notificationIds: notifications.map(notification => notification.id),
      summary: `${notifications.length} notification(s) ${input.category}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    }
    await this.adapter.saveDigest(digest)
    await this.deps.audit.record({
      action: "digest.create",
      resource: "digest",
      resourceId: digest.id,
      context: {tenantId: input.tenantId, actorId: input.actor?.actorId},
      detail: {userId: input.userId, category: input.category, items: digest.notificationIds.length, timeZone, locale},
    })
    await this.deps.emit("NotifyDigestCreated", {
      digestId: digest.id,
      userId: digest.userId,
      category: digest.category,
      items: digest.notificationIds.length,
      windowStart,
      windowEnd,
      timeZone,
      locale,
    }, {tenantId: input.tenantId, actorId: input.actor?.actorId})
    return digest
  }

  async run(digestId: string, tenantId?: string): Promise<Digest> {
    assertCapability(this.config, "digests", {surface: "service", operation: "digest.run"})
    this.requireTenant(tenantId)
    const digest = await this.adapter.getDigest(digestId)
    if (!digest) throw new NotifyError(NOTIFY_ERRORS.DIGEST_NOT_FOUND, {digestId})
    if (tenantId !== undefined && digest.tenantId !== tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {digestId})
    }
    if (digest.status === "sent" || digest.status === "cancelled") return digest
    const subscription = await this.adapter.findSubscription({
      userId: digest.userId,
      category: digest.category,
      tenantId: digest.tenantId,
    })
    const now = new Date(this.deps.now()).toISOString()
    if (subscription?.status === "unsubscribed") {
      const cancelled: Digest = {...digest, status: "cancelled", updatedAt: now}
      await this.adapter.saveDigest(cancelled)
      await this.deps.audit.record({
        action: "digest.cancelled",
        resource: "digest",
        resourceId: digest.id,
        outcome: "denied",
        context: {tenantId: digest.tenantId},
        detail: {userId: digest.userId, category: digest.category, reason: "unsubscribed"},
      })
      return cancelled
    }
    const updated: Digest = {
      ...digest,
      status: digest.notificationIds.length === 0 ? "empty" : "sent",
      sentAt: now,
      updatedAt: now,
    }
    await this.adapter.saveDigest(updated)
    await this.deps.audit.record({
      action: "digest.run",
      resource: "digest",
      resourceId: updated.id,
      context: {tenantId: updated.tenantId},
      detail: {userId: updated.userId, category: updated.category, items: updated.notificationIds.length},
    })
    await this.deps.emit("NotifyDigestSent", {
      digestId: updated.id,
      userId: updated.userId,
      items: updated.notificationIds.length,
    }, {tenantId: updated.tenantId})
    return updated
  }

  async unsubscribe(digestId: string, tenantId?: string): Promise<Digest> {
    assertCapability(this.config, "digests", {surface: "service", operation: "digest.unsubscribe"})
    this.requireTenant(tenantId)
    const digest = await this.adapter.getDigest(digestId)
    if (!digest) throw new NotifyError(NOTIFY_ERRORS.DIGEST_NOT_FOUND, {digestId})
    if (tenantId !== undefined && digest.tenantId !== tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {digestId})
    }
    if (this.deps.preferences) {
      await this.deps.preferences.unsubscribe({
        userId: digest.userId,
        category: digest.category,
        tenantId: digest.tenantId,
        actor: {actorId: "digest"},
      })
    }
    const now = new Date(this.deps.now()).toISOString()
    const updated: Digest = {...digest, status: "cancelled", updatedAt: now}
    await this.adapter.saveDigest(updated)
    await this.deps.audit.record({
      action: "digest.unsubscribe",
      resource: "digest",
      resourceId: digest.id,
      context: {tenantId: digest.tenantId},
      detail: {userId: digest.userId, category: digest.category},
    })
    return updated
  }

  async list(filter: Parameters<NotifyAdapter["listDigests"]>[0] = {}): Promise<Digest[]> {
    assertCapability(this.config, "digests", {surface: "service", operation: "digest.list"})
    this.requireTenant(filter.tenantId)
    return this.adapter.listDigests(filter)
  }
}
