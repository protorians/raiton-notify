import {defineEvent, t} from "raiton/contracts"

const envelope = {
  eventId: t.string(),
  occurredAt: t.string(),
  tenantId: t.optional(t.string()),
  actorId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
}

export const NotifyInstallationCompleted = defineEvent({
  name: "notify.installation.completed",
  version: 1,
  payload: t.object({
    ...envelope,
    mode: t.string(),
    capabilities: t.array(t.string()),
    adapter: t.string(),
    channels: t.array(t.string()),
  }),
})

export const NotifyStarted = defineEvent({
  name: "notify.started",
  version: 1,
  payload: t.object({
    ...envelope,
    capabilities: t.array(t.string()),
    adapter: t.string(),
    channels: t.array(t.string()),
  }),
})

export const NotifyTemplateCreated = defineEvent({
  name: "notify.template.created",
  version: 1,
  payload: t.object({
    ...envelope,
    templateId: t.string(),
    name: t.string(),
    category: t.string(),
    channels: t.array(t.string()),
    version: t.string(),
  }),
})

export const NotifyTemplateVersionActivated = defineEvent({
  name: "notify.template.version.activated",
  version: 1,
  payload: t.object({
    ...envelope,
    templateId: t.string(),
    name: t.string(),
    version: t.string(),
    locale: t.optional(t.string()),
  }),
})

export const NotifyTemplateDeprecated = defineEvent({
  name: "notify.template.deprecated",
  version: 1,
  payload: t.object({
    ...envelope,
    templateId: t.string(),
    name: t.string(),
    version: t.string(),
    sunsetAt: t.optional(t.string()),
  }),
})

export const NotifyQueued = defineEvent({
  name: "notify.queued",
  version: 1,
  payload: t.object({
    ...envelope,
    notificationId: t.string(),
    userId: t.string(),
    category: t.string(),
    channels: t.array(t.string()),
    priority: t.string(),
  }),
})

export const NotifySent = defineEvent({
  name: "notify.sent",
  version: 1,
  payload: t.object({
    ...envelope,
    notificationId: t.string(),
    deliveryId: t.string(),
    channel: t.string(),
    provider: t.string(),
    externalId: t.optional(t.string()),
    attempt: t.number(),
  }),
})

export const NotifyDelivered = defineEvent({
  name: "notify.delivered",
  version: 1,
  payload: t.object({
    ...envelope,
    notificationId: t.string(),
    deliveryId: t.string(),
    channel: t.string(),
    status: t.string(),
  }),
})

export const NotifyFailed = defineEvent({
  name: "notify.failed",
  version: 1,
  payload: t.object({
    ...envelope,
    notificationId: t.string(),
    deliveryId: t.optional(t.string()),
    channel: t.string(),
    attempts: t.number(),
    error: t.string(),
  }),
})

export const NotifyBounced = defineEvent({
  name: "notify.bounced",
  version: 1,
  payload: t.object({
    ...envelope,
    notificationId: t.string(),
    deliveryId: t.string(),
    channel: t.string(),
    status: t.string(),
    error: t.optional(t.string()),
  }),
})

export const NotifyComplained = defineEvent({
  name: "notify.complained",
  version: 1,
  payload: t.object({
    ...envelope,
    notificationId: t.string(),
    deliveryId: t.string(),
    channel: t.string(),
    status: t.string(),
    error: t.optional(t.string()),
  }),
})

export const NotifyRecipientSuppressed = defineEvent({
  name: "notify.recipient.suppressed",
  version: 1,
  payload: t.object({
    ...envelope,
    suppressionId: t.string(),
    channel: t.string(),
    reason: t.string(),
  }),
})

export const NotifyUndeliverable = defineEvent({
  name: "notify.undeliverable",
  version: 1,
  payload: t.object({
    ...envelope,
    notificationId: t.string(),
    userId: t.string(),
    reason: t.string(),
  }),
})

export const NotifyPreferenceUpdated = defineEvent({
  name: "notify.preference.updated",
  version: 1,
  payload: t.object({
    ...envelope,
    preferenceId: t.string(),
    userId: t.string(),
    channel: t.string(),
    category: t.string(),
    enabled: t.boolean(),
  }),
})

export const NotifyUnsubscribed = defineEvent({
  name: "notify.unsubscribed",
  version: 1,
  payload: t.object({
    ...envelope,
    userId: t.string(),
    category: t.string(),
    channel: t.optional(t.string()),
  }),
})

export const NotifyInboxRead = defineEvent({
  name: "notify.inbox.read",
  version: 1,
  payload: t.object({
    ...envelope,
    notificationId: t.string(),
    userId: t.string(),
    readAt: t.string(),
  }),
})

export const NotifyInboxArchived = defineEvent({
  name: "notify.inbox.archived",
  version: 1,
  payload: t.object({
    ...envelope,
    notificationId: t.string(),
    userId: t.string(),
    archivedAt: t.string(),
  }),
})

export const NotifyDigestCreated = defineEvent({
  name: "notify.digest.created",
  version: 1,
  payload: t.object({
    ...envelope,
    digestId: t.string(),
    userId: t.string(),
    category: t.string(),
    items: t.number(),
    windowStart: t.string(),
    windowEnd: t.string(),
  }),
})

export const NotifyDigestSent = defineEvent({
  name: "notify.digest.sent",
  version: 1,
  payload: t.object({
    ...envelope,
    digestId: t.string(),
    userId: t.string(),
    items: t.number(),
  }),
})

export const NotifyInboundReceived = defineEvent({
  name: "notify.inbound.received",
  version: 1,
  payload: t.object({
    ...envelope,
    inboundId: t.string(),
    source: t.string(),
    category: t.string(),
    status: t.string(),
  }),
})

export const NotifyInboundRejected = defineEvent({
  name: "notify.inbound.rejected",
  version: 1,
  payload: t.object({
    ...envelope,
    source: t.string(),
    reason: t.string(),
    eventId: t.optional(t.string()),
  }),
})

export const NotifySubscriptionChanged = defineEvent({
  name: "notify.subscription.changed",
  version: 1,
  payload: t.object({
    ...envelope,
    subscriptionId: t.string(),
    userId: t.string(),
    category: t.string(),
    status: t.string(),
  }),
})

export const NOTIFY_EVENTS = {
  NotifyInstallationCompleted,
  NotifyStarted,
  NotifyTemplateCreated,
  NotifyTemplateVersionActivated,
  NotifyTemplateDeprecated,
  NotifyQueued,
  NotifySent,
  NotifyDelivered,
  NotifyFailed,
  NotifyBounced,
  NotifyComplained,
  NotifyRecipientSuppressed,
  NotifyUndeliverable,
  NotifyPreferenceUpdated,
  NotifyUnsubscribed,
  NotifyInboxRead,
  NotifyInboxArchived,
  NotifyDigestCreated,
  NotifyDigestSent,
  NotifyInboundReceived,
  NotifyInboundRejected,
  NotifySubscriptionChanged,
} as const
