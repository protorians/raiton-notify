import type {
  Delivery,
  Digest,
  InboundMessage,
  Notification,
  NotifyAdapter,
  NotifyAuditEntry,
  NotifyConfig,
  NotifyEventContext,
  Preference,
  RecipientSuppression,
  Subscription,
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import type {NotifyAuditService} from "./audit.ts"
import type {NotifyHookRegistry} from "./hooks.ts"

const DAY_MS = 86_400_000

function clone<T>(value: T): T {
  return structuredClone(value)
}

/** Wraps the adapter so configured classified fields are protected at rest. */
export function createGovernedAdapter(
  adapter: NotifyAdapter,
  config: NotifyConfig,
  hooks: NotifyHookRegistry,
): NotifyAdapter {
  const fieldsByEntity = new Map<string, string[]>()
  for (const entry of config.privacy.classifiedFields) {
    const [entity, field] = entry.split(".")
    if (!entity || !field) continue
    const fields = fieldsByEntity.get(entity) ?? []
    fields.push(field)
    fieldsByEntity.set(entity, fields)
  }
  if (fieldsByEntity.size === 0) return adapter

  const protectRecord = async <T extends Record<string, any>>(entity: string, record: T | null): Promise<T | null> => {
    if (!record) return record
    const fields = fieldsByEntity.get(entity)
    if (!fields || fields.length === 0) return record
    const next = clone(record) as Record<string, any>
    const blindIndexes: Record<string, string> = {...(next.blindIndexes ?? {})}
    let changed = false
    for (const field of fields) {
      if (!(field in next)) continue
      const result = await hooks.protect({
        entity,
        field,
        value: next[field],
        tenantId: next.tenantId,
      })
      if (!result) continue
      next[field] = result.value
      if (result.blindIndex) {
        blindIndexes[field] = result.blindIndex
        changed = true
      }
    }
    if (changed) next.blindIndexes = blindIndexes
    return next as T
  }

  const unprotectRecord = async <T extends Record<string, any>>(entity: string, record: T | null): Promise<T | null> => {
    if (!record) return record
    const fields = fieldsByEntity.get(entity)
    if (!fields || fields.length === 0) return record
    const next = clone(record) as Record<string, any>
    for (const field of fields) {
      if (!(field in next)) continue
      const result = await hooks.unprotect({
        entity,
        field,
        value: next[field],
        tenantId: next.tenantId,
      })
      if (result) next[field] = result.value
    }
    return next as T
  }

  const methods = new Map<PropertyKey, any>()
  const original = adapter as any
  const wrapSave = (entity: string, method: string) => async (record: any) => {
    await original[method](await protectRecord(entity, record))
  }
  const wrapGet = (entity: string, method: string) => async (...args: any[]) => {
    return unprotectRecord(entity, await original[method](...args))
  }
  const wrapList = (entity: string, method: string) => async (...args: any[]) => {
    const records = await original[method](...args)
    return Promise.all(records.map((record: any) => unprotectRecord(entity, record)))
  }

  const bind = (entity: string, names: {save?: string; get?: string; list?: string; find?: string}) => {
    if (names.save) methods.set(names.save, wrapSave(entity, names.save))
    if (names.get) methods.set(names.get, wrapGet(entity, names.get))
    if (names.list) methods.set(names.list, wrapList(entity, names.list))
    if (names.find) methods.set(names.find, wrapGet(entity, names.find))
  }

  if (fieldsByEntity.has("Notification")) {
    bind("Notification", {save: "saveNotification", get: "getNotification", list: "listNotifications"})
  }
  if (fieldsByEntity.has("InboundMessage")) {
    bind("InboundMessage", {
      save: "saveInbound",
      get: "getInbound",
      find: "findInboundEvent",
      list: "listInbound",
    })
  }

  return new Proxy(adapter, {
    get(target, property, receiver) {
      if (methods.has(property)) return methods.get(property)
      const value = Reflect.get(target, property, receiver)
      return typeof value === "function" ? value.bind(target) : value
    },
  })
}

export interface GovernanceExport {
  userId: string
  tenantId?: string
  exportedAt: string
  notifications: Notification[]
  deliveries: Delivery[]
  preferences: Preference[]
  digests: Digest[]
  subscriptions: Subscription[]
  suppressions: RecipientSuppression[]
}

export interface GovernanceCounts {
  [key: string]: number
  notifications: number
  deliveries: number
  preferences: number
  digests: number
  subscriptions: number
  suppressions: number
  inbound: number
}

export interface RetentionReport {
  executedAt: string
  removed: Record<string, number>
}

/** Compliance-oriented DSR, retention and governance service (FR-010, FR-025). */
export class NotifyGovernanceService {
  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly hooks: NotifyHookRegistry,
    private readonly audit: NotifyAuditService,
    private readonly now: () => number,
  ) {}

  private requireTenant(tenantId?: string): void {
    if (this.config.mode === "multi" && !tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {surface: "privacy"})
    }
  }

  async exportUser(userId: string, tenantId?: string): Promise<GovernanceExport> {
    if (!userId?.trim()) throw new NotifyError(NOTIFY_ERRORS.PERMISSION_DENIED, {field: "userId"})
    this.requireTenant(tenantId)
    const notifications = await this.adapter.listNotifications({userId, tenantId})
    const deliveries: Delivery[] = []
    for (const notification of notifications) {
      deliveries.push(...await this.adapter.listDeliveries({notificationId: notification.id, tenantId}))
    }
    const preferences = await this.adapter.listPreferences({userId, tenantId})
    const digests = await this.adapter.listDigests({userId, tenantId})
    const subscriptions = await this.adapter.listSubscriptions({userId, tenantId})
    const recipients = new Set(notifications.map(notification => notification.recipient))
    const suppressions = (await this.adapter.listSuppressions({tenantId}))
      .filter(suppression => recipients.has(suppression.recipient))
    const context: NotifyEventContext = {tenantId, actorId: userId}
    const result: GovernanceExport = {
      userId,
      tenantId,
      exportedAt: new Date(this.now()).toISOString(),
      notifications,
      deliveries,
      preferences,
      digests,
      subscriptions,
      suppressions,
    }
    const counts = {
      notifications: notifications.length,
      deliveries: deliveries.length,
      preferences: preferences.length,
      digests: digests.length,
      subscriptions: subscriptions.length,
      suppressions: suppressions.length,
    }
    await this.hooks.onDsr({action: "export", userId, tenantId, counts})
    await this.audit.record({
      action: "privacy.export",
      resource: "user",
      resourceId: userId,
      context,
      detail: counts,
    })
    return result
  }

  async eraseUser(userId: string, tenantId?: string): Promise<{userId: string; erasedAt: string; counts: GovernanceCounts}> {
    if (!userId?.trim()) throw new NotifyError(NOTIFY_ERRORS.PERMISSION_DENIED, {field: "userId"})
    this.requireTenant(tenantId)
    const notifications = await this.adapter.listNotifications({userId, tenantId})
    const deliveries: Delivery[] = []
    for (const notification of notifications) {
      deliveries.push(...await this.adapter.listDeliveries({notificationId: notification.id, tenantId}))
    }
    const preferences = await this.adapter.listPreferences({userId, tenantId})
    const digests = await this.adapter.listDigests({userId, tenantId})
    const subscriptions = await this.adapter.listSubscriptions({userId, tenantId})
    const recipients = new Set(notifications.map(notification => notification.recipient))
    const suppressions = (await this.adapter.listSuppressions({tenantId}))
      .filter(suppression => recipients.has(suppression.recipient))
    const inbound = (await this.adapter.listInbound({tenantId}))
      .filter(message => String(message.payload.userId ?? "") === userId)

    for (const delivery of deliveries) await this.adapter.deleteDelivery(delivery.id)
    for (const notification of notifications) await this.adapter.deleteNotification(notification.id)
    for (const preference of preferences) await this.adapter.deletePreference(preference.id)
    for (const digest of digests) await this.adapter.deleteDigest(digest.id)
    for (const subscription of subscriptions) await this.adapter.deleteSubscription(subscription.id)
    for (const suppression of suppressions) await this.adapter.deleteSuppression(suppression.id)
    for (const message of inbound) await this.adapter.deleteInbound(message.id)

    const counts: GovernanceCounts = {
      notifications: notifications.length,
      deliveries: deliveries.length,
      preferences: preferences.length,
      digests: digests.length,
      subscriptions: subscriptions.length,
      suppressions: suppressions.length,
      inbound: inbound.length,
    }
    await this.hooks.onDsr({action: "erase", userId, tenantId, counts})
    await this.audit.record({
      action: "privacy.erase",
      resource: "user",
      resourceId: userId,
      outcome: "success",
      context: {tenantId, actorId: userId},
      detail: counts,
    })
    return {userId, erasedAt: new Date(this.now()).toISOString(), counts}
  }

  async runRetention(options: {tenantId?: string; at?: string} = {}): Promise<RetentionReport> {
    const tenantId = options.tenantId
    this.requireTenant(tenantId)
    const now = options.at ? Date.parse(options.at) : this.now()
    const removed: Record<string, number> = {notifications: 0, deliveries: 0, inbound: 0}
    const runEntity = async (
      entity: string,
      key: keyof typeof removed,
      days: number,
      list: () => Promise<Array<{id: string; createdAt?: string; receivedAt?: string}>>,
      remove: (id: string) => Promise<void>,
    ) => {
      const cutoffMs = now - days * DAY_MS
      const cutoff = new Date(cutoffMs).toISOString()
      const records = await list()
      let count = 0
      for (const record of records) {
        const at = record.createdAt ?? record.receivedAt
        if (!at) continue
        if (Date.parse(at) < cutoffMs) {
          await remove(record.id)
          count += 1
        }
      }
      removed[key] = count
      if (count > 0) {
        await this.hooks.onRetention({entity, removed: count, cutoff, tenantId})
        await this.audit.record({
          action: "retention.run",
          resource: entity,
          outcome: "success",
          context: {tenantId},
          detail: {removed: count, cutoff},
        })
      }
    }

    await runEntity(
      "Notification",
      "notifications",
      this.config.retention.notificationsDays,
      async () => {
        const notifications = await this.adapter.listNotifications({tenantId})
        const ids = new Set(notifications.map(item => item.id))
        // Deliveries are removed with their notification below; retention order
        // keeps dependents from being orphaned.
        void ids
        return notifications
      },
      id => this.adapter.deleteNotification(id),
    )
    await runEntity(
      "Delivery",
      "deliveries",
      this.config.retention.deliveriesDays,
      () => this.adapter.listDeliveries({tenantId}),
      id => this.adapter.deleteDelivery(id),
    )
    await runEntity(
      "InboundMessage",
      "inbound",
      this.config.retention.inboundDays,
      () => this.adapter.listInbound({tenantId}),
      id => this.adapter.deleteInbound(id),
    )
    // Notifications removed above can leave deliveries orphaned; purge the
    // deliveries whose notification no longer exists.
    const remainingNotifications = new Set((await this.adapter.listNotifications({tenantId})).map(item => item.id))
    for (const delivery of await this.adapter.listDeliveries({tenantId})) {
      if (!remainingNotifications.has(delivery.notificationId)) {
        await this.adapter.deleteDelivery(delivery.id)
      }
    }
    return {executedAt: new Date(now).toISOString(), removed}
  }
}
