import {randomUUID} from "node:crypto"
import type {
  Digest,
  DigestInput,
  NotifyAdapter,
  NotifyConfig,
  NotifyEventContext,
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import type {NotifyAuditService} from "./audit.ts"

export interface DigestServiceDeps {
  audit: NotifyAuditService
  now: () => number
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
}

export class DigestService {
  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly deps: DigestServiceDeps,
  ) {}

  async create(input: DigestInput): Promise<Digest> {
    if (!input.userId?.trim() || !input.category?.trim()) {
      throw new NotifyError(NOTIFY_ERRORS.DIGEST_INVALID, {field: "userId/category"})
    }
    const now = this.deps.now()
    const windowEnd = input.windowEnd ?? new Date(now).toISOString()
    const windowStart = input.windowStart
      ?? new Date(now - this.config.digests.windowMinutes * 60_000).toISOString()
    if (Date.parse(windowStart) >= Date.parse(windowEnd)) {
      throw new NotifyError(NOTIFY_ERRORS.DIGEST_INVALID, {field: "window", windowStart, windowEnd})
    }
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
    const nowIso = new Date(now).toISOString()
    const digest: Digest = {
      id: randomUUID(),
      tenantId: input.tenantId,
      userId: input.userId,
      category: input.category,
      windowStart,
      windowEnd,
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
      detail: {userId: input.userId, category: input.category, items: digest.notificationIds.length},
    })
    await this.deps.emit("NotifyDigestCreated", {
      digestId: digest.id,
      userId: digest.userId,
      category: digest.category,
      items: digest.notificationIds.length,
      windowStart,
      windowEnd,
    }, {tenantId: input.tenantId, actorId: input.actor?.actorId})
    return digest
  }

  async run(digestId: string, tenantId?: string): Promise<Digest> {
    const digest = await this.adapter.getDigest(digestId)
    if (!digest) throw new NotifyError(NOTIFY_ERRORS.DIGEST_NOT_FOUND, {digestId})
    if (tenantId !== undefined && digest.tenantId !== tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {digestId})
    }
    if (digest.status === "sent") return digest
    const now = new Date(this.deps.now()).toISOString()
    const updated: Digest = {
      ...digest,
      status: digest.notificationIds.length === 0 ? "empty" : "sent",
      sentAt: now,
      updatedAt: now,
    }
    await this.adapter.saveDigest(updated)
    await this.deps.emit("NotifyDigestSent", {
      digestId: updated.id,
      userId: updated.userId,
      items: updated.notificationIds.length,
    }, {tenantId: updated.tenantId})
    return updated
  }

  async list(filter: Parameters<NotifyAdapter["listDigests"]>[0] = {}): Promise<Digest[]> {
    return this.adapter.listDigests(filter)
  }
}
