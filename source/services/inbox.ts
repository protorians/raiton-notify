import type {
  InboxQuery,
  InboxResult,
  Notification,
  NotifyAdapter,
  NotifyConfig,
  NotifyEventContext,
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import {assertCapability} from "../capabilities.ts"
import type {NotifyAuditService} from "./audit.ts"

export interface InboxServiceDeps {
  audit?: NotifyAuditService
  now: () => number
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
}

export class InboxService {
  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly deps: InboxServiceDeps,
  ) {}

  private requireTenant(tenantId?: string): void {
    if (this.config.mode === "multi" && !tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {surface: "inbox"})
    }
  }

  async list(query: InboxQuery): Promise<InboxResult> {
    assertCapability(this.config, "in-app", {surface: "service", operation: "inbox.list"})
    this.requireTenant(query.tenantId)
    if (!query.userId) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_NOT_FOUND, {field: "userId"})
    const notifications = (await this.adapter.listNotifications({
      tenantId: query.tenantId,
      userId: query.userId,
      channel: "in-app",
    }))
      .filter(notification => query.archived ? Boolean(notification.archivedAt) : !notification.archivedAt)
      .filter(notification => !query.unreadOnly || !notification.readAt)
      .slice(0, query.limit ?? 50)
    const items = await Promise.all(notifications.map(async notification => ({
      notification,
      deliveries: await this.adapter.listDeliveries({notificationId: notification.id}),
    })))
    const unread = (await this.adapter.listNotifications({
      tenantId: query.tenantId,
      userId: query.userId,
      channel: "in-app",
    })).filter(notification => !notification.readAt && !notification.archivedAt).length
    return {items, unread}
  }

  async markRead(input: {notificationId: string; userId: string; tenantId?: string}): Promise<Notification> {
    assertCapability(this.config, "in-app", {surface: "service", operation: "inbox.read"})
    this.requireTenant(input.tenantId)
    const notification = await this.require(input.notificationId, input.userId, input.tenantId)
    const now = new Date(this.deps.now()).toISOString()
    const updated: Notification = {...notification, readAt: notification.readAt ?? now, updatedAt: now}
    await this.adapter.saveNotification(updated)
    await this.deps.audit?.record({
      action: "inbox.read",
      resource: "notification",
      resourceId: updated.id,
      context: {tenantId: updated.tenantId, actorId: updated.userId},
    })
    await this.deps.emit("NotifyInboxRead", {
      notificationId: updated.id,
      userId: updated.userId,
      readAt: now,
    }, {tenantId: updated.tenantId})
    return updated
  }

  async archive(input: {notificationId: string; userId: string; tenantId?: string}): Promise<Notification> {
    assertCapability(this.config, "in-app", {surface: "service", operation: "inbox.archive"})
    this.requireTenant(input.tenantId)
    const notification = await this.require(input.notificationId, input.userId, input.tenantId)
    const now = new Date(this.deps.now()).toISOString()
    const updated: Notification = {...notification, archivedAt: now, updatedAt: now}
    await this.adapter.saveNotification(updated)
    await this.deps.audit?.record({
      action: "inbox.archive",
      resource: "notification",
      resourceId: updated.id,
      context: {tenantId: updated.tenantId, actorId: updated.userId},
    })
    await this.deps.emit("NotifyInboxArchived", {
      notificationId: updated.id,
      userId: updated.userId,
      archivedAt: now,
    }, {tenantId: updated.tenantId})
    return updated
  }

  async badge(input: {userId: string; tenantId?: string}): Promise<number> {
    assertCapability(this.config, "in-app", {surface: "service", operation: "inbox.badge"})
    this.requireTenant(input.tenantId)
    const notifications = await this.adapter.listNotifications({
      tenantId: input.tenantId,
      userId: input.userId,
      channel: "in-app",
    })
    return notifications.filter(notification => !notification.readAt && !notification.archivedAt).length
  }

  private async require(notificationId: string, userId: string, tenantId?: string): Promise<Notification> {
    const notification = await this.adapter.getNotification(notificationId)
    if (!notification) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_NOT_FOUND, {notificationId})
    if (notification.userId !== userId) {
      throw new NotifyError(NOTIFY_ERRORS.PERMISSION_DENIED, {notificationId})
    }
    if (tenantId !== undefined && notification.tenantId !== tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {notificationId})
    }
    return notification
  }
}
