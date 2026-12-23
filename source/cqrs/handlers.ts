import {CommandHandler, QueryHandler} from "raiton/cqrs"
import {Hookable} from "raiton/framework"
import {NotifyRuntime} from "../kernel.ts"
import type {
  ChannelType,
  DeliveryStatus,
  NotificationPriority,
  NotificationStatus,
  NotifyActor,
  RenderFormat,
  TemplateStatus,
} from "../types.ts"
import * as C from "./contracts.ts"

function kernel() {
  return NotifyRuntime.require()
}

function actorOf(payload: Record<string, any>): NotifyActor {
  return {
    actorId: payload.actorId,
    tenantId: payload.tenantId,
    correlationId: payload.correlationId,
  }
}

@Hookable()
@CommandHandler(C.SendNotificationCommand)
export class SendNotificationHandler {
  async handle(message: any) {
    return kernel().notifications.send({
      userId: message.payload.userId,
      recipient: message.payload.recipient,
      category: message.payload.category,
      template: message.payload.template,
      version: message.payload.version,
      channels: message.payload.channels as ChannelType[] | undefined,
      priority: message.payload.priority as NotificationPriority | undefined,
      locale: message.payload.locale,
      data: message.payload.data,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
      at: message.payload.at,
    })
  }
}

@Hookable()
@QueryHandler(C.GetNotificationQuery)
export class GetNotificationHandler {
  async handle(message: any) {
    return kernel().notifications.get(message.payload.notificationId, message.payload.tenantId)
  }
}

@Hookable()
@QueryHandler(C.ListNotificationsQuery)
export class ListNotificationsHandler {
  async handle(message: any) {
    return kernel().notifications.list({
      tenantId: message.payload.tenantId,
      userId: message.payload.userId,
      status: message.payload.status as NotificationStatus | undefined,
      category: message.payload.category,
      channel: message.payload.channel as ChannelType | undefined,
    })
  }
}

@Hookable()
@CommandHandler(C.RecordDeliveryEventCommand)
export class RecordDeliveryEventHandler {
  async handle(message: any) {
    return kernel().notifications.recordDeliveryEvent({
      deliveryId: message.payload.deliveryId,
      notificationId: message.payload.notificationId,
      channel: message.payload.channel as ChannelType,
      status: message.payload.status as DeliveryStatus,
      externalId: message.payload.externalId,
      error: message.payload.error,
      tenantId: message.payload.tenantId,
    })
  }
}

@Hookable()
@CommandHandler(C.CreateTemplateCommand)
export class CreateTemplateHandler {
  async handle(message: any) {
    return kernel().templates.create({
      name: message.payload.name,
      category: message.payload.category,
      channels: message.payload.channels as ChannelType[],
      body: message.payload.body,
      subject: message.payload.subject,
      format: message.payload.format as RenderFormat | undefined,
      locale: message.payload.locale,
      version: message.payload.version,
      variables: message.payload.variables,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@CommandHandler(C.AddTemplateVersionCommand)
export class AddTemplateVersionHandler {
  async handle(message: any) {
    return kernel().templates.addVersion({
      template: message.payload.template,
      body: message.payload.body,
      subject: message.payload.subject,
      format: message.payload.format as RenderFormat | undefined,
      locale: message.payload.locale,
      version: message.payload.version,
      variables: message.payload.variables,
      activate: message.payload.activate,
      sunsetAt: message.payload.sunsetAt,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@CommandHandler(C.DeprecateTemplateCommand)
export class DeprecateTemplateHandler {
  async handle(message: any) {
    return kernel().templates.deprecate({
      template: message.payload.template,
      version: message.payload.version,
      sunsetAt: message.payload.sunsetAt,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.ListTemplatesQuery)
export class ListTemplatesHandler {
  async handle(message: any) {
    return kernel().templates.list({
      tenantId: message.payload.tenantId,
      name: message.payload.name,
      category: message.payload.category,
    })
  }
}

@Hookable()
@QueryHandler(C.PreviewTemplateQuery)
export class PreviewTemplateHandler {
  async handle(message: any) {
    return kernel().templates.preview(message.payload.template, {
      locale: message.payload.locale,
      variables: message.payload.variables,
    }, message.payload.tenantId)
  }
}

@Hookable()
@CommandHandler(C.SetPreferenceCommand)
export class SetPreferenceHandler {
  async handle(message: any) {
    return kernel().preferences.set({
      userId: message.payload.userId,
      organizationId: message.payload.organizationId,
      channel: message.payload.channel as ChannelType,
      category: message.payload.category,
      enabled: message.payload.enabled,
      locale: message.payload.locale,
      quietHours: message.payload.quietHours,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.ListPreferencesQuery)
export class ListPreferencesHandler {
  async handle(message: any) {
    return kernel().preferences.list({
      tenantId: message.payload.tenantId,
      userId: message.payload.userId,
      channel: message.payload.channel as ChannelType | undefined,
      category: message.payload.category,
    })
  }
}

@Hookable()
@CommandHandler(C.UnsubscribeCommand)
export class UnsubscribeHandler {
  async handle(message: any) {
    return kernel().preferences.unsubscribe({
      userId: message.payload.userId,
      category: message.payload.category,
      channels: message.payload.channels as ChannelType[] | undefined,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.InboxListQuery)
export class InboxHandler {
  async handle(message: any) {
    return kernel().inbox.list({
      userId: message.payload.userId,
      tenantId: message.payload.tenantId,
      unreadOnly: message.payload.unreadOnly,
      archived: message.payload.archived,
      limit: message.payload.limit,
    })
  }
}

@Hookable()
@QueryHandler(C.InboxBadgeQuery)
export class InboxBadgeHandler {
  async handle(message: any) {
    return {unread: await kernel().inbox.badge({userId: message.payload.userId, tenantId: message.payload.tenantId})}
  }
}

@Hookable()
@CommandHandler(C.MarkInboxReadCommand)
export class MarkInboxReadHandler {
  async handle(message: any) {
    return kernel().inbox.markRead({
      notificationId: message.payload.notificationId,
      userId: message.payload.userId,
      tenantId: message.payload.tenantId,
    })
  }
}

@Hookable()
@CommandHandler(C.ArchiveInboxCommand)
export class ArchiveInboxHandler {
  async handle(message: any) {
    return kernel().inbox.archive({
      notificationId: message.payload.notificationId,
      userId: message.payload.userId,
      tenantId: message.payload.tenantId,
    })
  }
}

@Hookable()
@CommandHandler(C.CreateDigestCommand)
export class CreateDigestHandler {
  async handle(message: any) {
    return kernel().digests.create({
      userId: message.payload.userId,
      category: message.payload.category,
      windowStart: message.payload.windowStart,
      windowEnd: message.payload.windowEnd,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@CommandHandler(C.RunDigestCommand)
export class RunDigestHandler {
  async handle(message: any) {
    return kernel().digests.run(message.payload.digestId, message.payload.tenantId)
  }
}

@Hookable()
@QueryHandler(C.ListDigestsQuery)
export class ListDigestsHandler {
  async handle(message: any) {
    return kernel().digests.list({
      tenantId: message.payload.tenantId,
      userId: message.payload.userId,
      status: message.payload.status,
    })
  }
}

@Hookable()
@CommandHandler(C.ReceiveInboundCommand)
export class ReceiveInboundHandler {
  async handle(message: any) {
    return kernel().inbound.receive({
      source: message.payload.source,
      payload: message.payload.payload,
      raw: message.payload.raw,
      signature: message.payload.signature,
      timestamp: message.payload.timestamp,
      eventId: message.payload.eventId,
      tenantId: message.payload.tenantId,
    })
  }
}

@Hookable()
@QueryHandler(C.ListInboundQuery)
export class ListInboundHandler {
  async handle(message: any) {
    return kernel().inbound.list({
      tenantId: message.payload.tenantId,
      status: message.payload.status,
      source: message.payload.source,
    })
  }
}

@Hookable()
@QueryHandler(C.ListChannelsQuery)
export class ListChannelsHandler {
  async handle(_message: any) {
    return kernel().channels.listChannels()
  }
}

@Hookable()
@CommandHandler(C.UpdateChannelCommand)
export class UpdateChannelHandler {
  async handle(message: any) {
    return kernel().channels.setChannel({
      type: message.payload.type,
      enabled: message.payload.enabled,
      provider: message.payload.provider,
      fallback: message.payload.fallback as ChannelType[] | undefined,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.NotifyHealthQuery)
export class NotifyHealthHandler {
  async handle(_message: any) {
    return kernel().health()
  }
}

@Hookable()
@QueryHandler(C.ExportUserDataQuery)
export class ExportUserDataHandler {
  async handle(message: any) {
    return kernel().privacy.exportUser(message.payload.userId, message.payload.tenantId)
  }
}

@Hookable()
@CommandHandler(C.EraseUserDataCommand)
export class EraseUserDataHandler {
  async handle(message: any) {
    return kernel().privacy.eraseUser(message.payload.userId, message.payload.tenantId)
  }
}

@Hookable()
@CommandHandler(C.RunRetentionCommand)
export class RunRetentionHandler {
  async handle(message: any) {
    return kernel().privacy.runRetention({tenantId: message.payload.tenantId, at: message.payload.at})
  }
}

export type {TemplateStatus}
