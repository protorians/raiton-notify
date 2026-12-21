import {defineCommand, defineQuery, t} from "raiton/contracts"

const ctx = {
  actorId: t.optional(t.string()),
  tenantId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
}

const templateMessage = t.object({
  key: t.string().min(1),
  value: t.string(),
})

void templateMessage

export const SendNotificationCommand = defineCommand({
  name: "notify.send",
  version: 1,
  payload: t.object({
    userId: t.string().min(1),
    recipient: t.string().min(1),
    category: t.string().min(1),
    template: t.optional(t.string()),
    version: t.optional(t.string()),
    channels: t.optional(t.array(t.string())),
    priority: t.optional(t.string()),
    locale: t.optional(t.string()),
    data: t.optional(t.any()),
    at: t.optional(t.string()),
    ...ctx,
  }),
})

export const GetNotificationQuery = defineQuery({
  name: "notify.get",
  version: 1,
  payload: t.object({notificationId: t.string().min(1), ...ctx}),
})

export const ListNotificationsQuery = defineQuery({
  name: "notify.list",
  version: 1,
  payload: t.object({
    userId: t.optional(t.string()),
    status: t.optional(t.string()),
    category: t.optional(t.string()),
    channel: t.optional(t.string()),
    ...ctx,
  }),
})

export const RecordDeliveryEventCommand = defineCommand({
  name: "notify.delivery.record",
  version: 1,
  payload: t.object({
    deliveryId: t.optional(t.string()),
    notificationId: t.optional(t.string()),
    channel: t.string(),
    status: t.string(),
    externalId: t.optional(t.string()),
    error: t.optional(t.string()),
    ...ctx,
  }),
})

export const CreateTemplateCommand = defineCommand({
  name: "notify.template.create",
  version: 1,
  payload: t.object({
    name: t.string().min(1),
    category: t.string().min(1),
    channels: t.array(t.string()),
    body: t.string().min(1),
    subject: t.optional(t.string()),
    format: t.optional(t.string()),
    locale: t.optional(t.string()),
    version: t.optional(t.string()),
    variables: t.optional(t.array(t.string())),
    ...ctx,
  }),
})

export const AddTemplateVersionCommand = defineCommand({
  name: "notify.template.version",
  version: 1,
  payload: t.object({
    template: t.string().min(1),
    body: t.string().min(1),
    subject: t.optional(t.string()),
    format: t.optional(t.string()),
    locale: t.optional(t.string()),
    version: t.optional(t.string()),
    variables: t.optional(t.array(t.string())),
    activate: t.optional(t.boolean()),
    sunsetAt: t.optional(t.string()),
    ...ctx,
  }),
})

export const DeprecateTemplateCommand = defineCommand({
  name: "notify.template.deprecate",
  version: 1,
  payload: t.object({
    template: t.string().min(1),
    version: t.string().min(1),
    sunsetAt: t.optional(t.string()),
    ...ctx,
  }),
})

export const ListTemplatesQuery = defineQuery({
  name: "notify.templates.list",
  version: 1,
  payload: t.object({
    name: t.optional(t.string()),
    category: t.optional(t.string()),
    ...ctx,
  }),
})

export const PreviewTemplateQuery = defineQuery({
  name: "notify.templates.preview",
  version: 1,
  payload: t.object({
    template: t.string().min(1),
    locale: t.optional(t.string()),
    variables: t.optional(t.any()),
    ...ctx,
  }),
})

export const SetPreferenceCommand = defineCommand({
  name: "notify.preference.set",
  version: 1,
  payload: t.object({
    userId: t.string().min(1),
    organizationId: t.optional(t.string()),
    channel: t.string(),
    category: t.string().min(1),
    enabled: t.boolean(),
    locale: t.optional(t.string()),
    quietHours: t.optional(t.any()),
    ...ctx,
  }),
})

export const ListPreferencesQuery = defineQuery({
  name: "notify.preference.list",
  version: 1,
  payload: t.object({
    userId: t.optional(t.string()),
    channel: t.optional(t.string()),
    category: t.optional(t.string()),
    ...ctx,
  }),
})

export const UnsubscribeCommand = defineCommand({
  name: "notify.preference.unsubscribe",
  version: 1,
  payload: t.object({
    userId: t.string().min(1),
    category: t.string().min(1),
    channels: t.optional(t.array(t.string())),
    ...ctx,
  }),
})

export const InboxListQuery = defineQuery({
  name: "notify.inbox",
  version: 1,
  payload: t.object({
    userId: t.string().min(1),
    unreadOnly: t.optional(t.boolean()),
    archived: t.optional(t.boolean()),
    limit: t.optional(t.number()),
    ...ctx,
  }),
})

export const InboxBadgeQuery = defineQuery({
  name: "notify.inbox.badge",
  version: 1,
  payload: t.object({userId: t.string().min(1), ...ctx}),
})

export const MarkInboxReadCommand = defineCommand({
  name: "notify.inbox.read",
  version: 1,
  payload: t.object({notificationId: t.string().min(1), userId: t.string().min(1), ...ctx}),
})

export const ArchiveInboxCommand = defineCommand({
  name: "notify.inbox.archive",
  version: 1,
  payload: t.object({notificationId: t.string().min(1), userId: t.string().min(1), ...ctx}),
})

export const CreateDigestCommand = defineCommand({
  name: "notify.digest.create",
  version: 1,
  payload: t.object({
    userId: t.string().min(1),
    category: t.string().min(1),
    windowStart: t.optional(t.string()),
    windowEnd: t.optional(t.string()),
    ...ctx,
  }),
})

export const RunDigestCommand = defineCommand({
  name: "notify.digest.run",
  version: 1,
  payload: t.object({digestId: t.string().min(1), ...ctx}),
})

export const ListDigestsQuery = defineQuery({
  name: "notify.digest.list",
  version: 1,
  payload: t.object({
    userId: t.optional(t.string()),
    status: t.optional(t.string()),
    ...ctx,
  }),
})

export const ReceiveInboundCommand = defineCommand({
  name: "notify.inbound.receive",
  version: 1,
  payload: t.object({
    source: t.string().min(1),
    payload: t.any(),
    raw: t.optional(t.string()),
    signature: t.optional(t.string()),
    timestamp: t.optional(t.string()),
    eventId: t.optional(t.string()),
    ...ctx,
  }),
})

export const ListInboundQuery = defineQuery({
  name: "notify.inbound.list",
  version: 1,
  payload: t.object({
    status: t.optional(t.string()),
    source: t.optional(t.string()),
    ...ctx,
  }),
})

export const ListChannelsQuery = defineQuery({
  name: "notify.channels.list",
  version: 1,
  payload: t.object({}),
})

export const UpdateChannelCommand = defineCommand({
  name: "notify.channel.update",
  version: 1,
  payload: t.object({
    type: t.string(),
    enabled: t.optional(t.boolean()),
    provider: t.optional(t.string()),
    fallback: t.optional(t.array(t.string())),
    ...ctx,
  }),
})

export const NotifyHealthQuery = defineQuery({
  name: "notify.health",
  version: 1,
  payload: t.object({}),
})

export const ExportUserDataQuery = defineQuery({
  name: "notify.privacy.export",
  version: 1,
  payload: t.object({
    userId: t.string().min(1),
    ...ctx,
  }),
})

export const EraseUserDataCommand = defineCommand({
  name: "notify.privacy.erase",
  version: 1,
  payload: t.object({
    userId: t.string().min(1),
    ...ctx,
  }),
})

export const RunRetentionCommand = defineCommand({
  name: "notify.retention.run",
  version: 1,
  payload: t.object({
    at: t.optional(t.string()),
    ...ctx,
  }),
})
