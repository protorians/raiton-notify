import {t} from "raiton/contracts"
import {capabilitiesForPath, requirementSatisfied} from "../capabilities.ts"

const actor = {
  actorId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
}

const tenant = {tenantId: t.optional(t.string())}

export const SendBody = t.object({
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
  ...tenant,
  ...actor,
})

export const TemplateBody = t.object({
  name: t.string().min(1),
  category: t.string().min(1),
  channels: t.array(t.string()),
  body: t.string().min(1),
  subject: t.optional(t.string()),
  format: t.optional(t.string()),
  locale: t.optional(t.string()),
  version: t.optional(t.string()),
  variables: t.optional(t.array(t.string())),
  ...tenant,
  ...actor,
})

export const TemplateVersionBody = t.object({
  template: t.string().min(1),
  body: t.string().min(1),
  subject: t.optional(t.string()),
  format: t.optional(t.string()),
  locale: t.optional(t.string()),
  version: t.optional(t.string()),
  variables: t.optional(t.array(t.string())),
  activate: t.optional(t.boolean()),
  sunsetAt: t.optional(t.string()),
  ...tenant,
  ...actor,
})

export const PreferenceBody = t.object({
  userId: t.string().min(1),
  organizationId: t.optional(t.string()),
  channel: t.string(),
  category: t.string().min(1),
  enabled: t.boolean(),
  locale: t.optional(t.string()),
  quietHours: t.optional(t.any()),
  ...tenant,
  ...actor,
})

export const InboundBody = t.object({
  source: t.string().min(1),
  payload: t.any(),
  raw: t.optional(t.string()),
  signature: t.optional(t.string()),
  timestamp: t.optional(t.string()),
  eventId: t.optional(t.string()),
  ...tenant,
})

export const UnsubscribeBody = t.object({
  userId: t.string().min(1),
  category: t.string().min(1),
  channels: t.optional(t.array(t.string())),
  ...tenant,
  ...actor,
})

export const ChannelUpdateBody = t.object({
  type: t.string().min(1),
  enabled: t.optional(t.boolean()),
  provider: t.optional(t.string()),
  fallback: t.optional(t.array(t.string())),
  limits: t.optional(t.any()),
  ...tenant,
  ...actor,
})

export const PrivacySubjectBody = t.object({
  userId: t.string().min(1),
  ...tenant,
  ...actor,
})

export const RetentionBody = t.object({
  at: t.optional(t.string()),
  ...tenant,
  ...actor,
})

export const PreviewTemplateBody = t.object({
  template: t.string().min(1),
  locale: t.optional(t.string()),
  variables: t.optional(t.any()),
  ...tenant,
  ...actor,
})

export const InboxActionBody = t.object({
  notificationId: t.string().min(1),
  userId: t.string().min(1),
  ...tenant,
  ...actor,
})

export const DigestRunBody = t.object({
  digestId: t.string().min(1),
  ...tenant,
  ...actor,
})

export const View = t.any()

export const DeliveryEventBody = t.object({
  deliveryId: t.optional(t.string()),
  notificationId: t.optional(t.string()),
  channel: t.string(),
  status: t.string(),
  externalId: t.optional(t.string()),
  error: t.optional(t.string()),
  ...tenant,
})

export const NotificationOutput = t.object({
  id: t.string(),
  tenantId: t.optional(t.string()),
  userId: t.string(),
  recipient: t.string(),
  category: t.string(),
  priority: t.string(),
  channels: t.array(t.string()),
  locale: t.string(),
  data: t.any(),
  templateName: t.optional(t.string()),
  templateVersion: t.optional(t.string()),
  status: t.string(),
  readAt: t.optional(t.string()),
  archivedAt: t.optional(t.string()),
  createdAt: t.string(),
  updatedAt: t.string(),
})

export const DeliveryOutput = t.object({
  id: t.string(),
  notificationId: t.string(),
  channel: t.string(),
  provider: t.string(),
  status: t.string(),
  attempt: t.number(),
  error: t.optional(t.string()),
  externalId: t.optional(t.string()),
  createdAt: t.string(),
  updatedAt: t.string(),
})

export const TemplateOutput = t.object({
  id: t.string(),
  name: t.string(),
  category: t.string(),
  channels: t.array(t.string()),
  variables: t.array(t.string()),
  currentVersion: t.string(),
  createdAt: t.string(),
  updatedAt: t.string(),
})

export const PreferenceOutput = t.object({
  id: t.string(),
  tenantId: t.optional(t.string()),
  userId: t.string(),
  organizationId: t.optional(t.string()),
  channel: t.string(),
  category: t.string(),
  enabled: t.boolean(),
  locale: t.optional(t.string()),
  quietHours: t.optional(t.any()),
  createdAt: t.string(),
  updatedAt: t.string(),
})

export const HealthOutput = t.object({
  status: t.string(),
  mode: t.string(),
  adapter: t.string(),
  capabilities: t.array(t.string()),
  contractVersion: t.string(),
  migrations: t.any(),
  counts: t.any(),
  checks: t.array(t.any()),
})

export interface NotifyHttpContract {
  method: "GET" | "POST" | "DELETE"
  path: string
  scopes: readonly string[]
  body?: unknown
  output?: unknown
}

export const NOTIFY_HTTP_CONTRACTS = {
  health: {method: "GET", path: "/notify/health", scopes: ["notify:read"], output: HealthOutput},
  send: {method: "POST", path: "/notify/send", scopes: ["notify:send"], body: SendBody, output: t.any()},
  status: {method: "GET", path: "/notify/status", scopes: ["notify:read"], output: NotificationOutput},
  notifications: {method: "GET", path: "/notify/notifications", scopes: ["notify:read"], output: t.array(NotificationOutput)},
  deliveryEvent: {method: "POST", path: "/notify/deliveries/event", scopes: ["notify:delivery:write"], body: DeliveryEventBody, output: DeliveryOutput},
  templates: {method: "GET", path: "/notify/templates", scopes: ["notify:templates:read"], output: t.array(TemplateOutput)},
  createTemplate: {method: "POST", path: "/notify/templates", scopes: ["notify:templates:write"], body: TemplateBody, output: t.any()},
  templateVersion: {method: "POST", path: "/notify/templates/version", scopes: ["notify:templates:write"], body: TemplateVersionBody, output: t.any()},
  previewTemplate: {method: "POST", path: "/notify/templates/preview", scopes: ["notify:templates:read"], body: PreviewTemplateBody, output: t.any()},
  preferences: {method: "GET", path: "/notify/preferences", scopes: ["notify:preferences:read"], output: t.array(PreferenceOutput)},
  updatePreference: {method: "POST", path: "/notify/preferences", scopes: ["notify:preferences:write"], body: PreferenceBody, output: PreferenceOutput},
  unsubscribe: {method: "POST", path: "/notify/preferences/unsubscribe", scopes: ["notify:preferences:write"], body: UnsubscribeBody, output: t.any()},
  inbox: {method: "GET", path: "/notify/inbox", scopes: ["notify:inbox:read"], output: t.any()},
  inboxRead: {method: "POST", path: "/notify/inbox/read", scopes: ["notify:inbox:write"], body: InboxActionBody},
  inboxArchive: {method: "POST", path: "/notify/inbox/archive", scopes: ["notify:inbox:write"], body: InboxActionBody},
  inboxBadge: {method: "GET", path: "/notify/inbox/badge", scopes: ["notify:inbox:read"]},
  digests: {method: "GET", path: "/notify/digests", scopes: ["notify:digest:read"]},
  createDigest: {method: "POST", path: "/notify/digests", scopes: ["notify:digest:write"]},
  runDigest: {method: "POST", path: "/notify/digests/run", scopes: ["notify:digest:write"], body: DigestRunBody},
  inbound: {method: "POST", path: "/notify/inbound", scopes: ["notify:inbound:write"], body: InboundBody, output: t.any()},
  channels: {method: "GET", path: "/notify/channels", scopes: ["notify:read"]},
  updateChannel: {method: "POST", path: "/notify/channels/update", scopes: ["notify:admin"], body: ChannelUpdateBody, output: t.any()},
  privacyExport: {method: "POST", path: "/notify/privacy/export", scopes: ["notify:privacy:read"], body: PrivacySubjectBody, output: t.any()},
  privacyErase: {method: "POST", path: "/notify/privacy/erase", scopes: ["notify:privacy:erase"], body: PrivacySubjectBody, output: t.any()},
  retentionRun: {method: "POST", path: "/notify/privacy/retention", scopes: ["notify:admin"], body: RetentionBody, output: t.any()},
} as const satisfies Record<string, NotifyHttpContract>

/** REST contracts reachable for a given configuration (disabled capabilities mount nothing). */
export function notifyHttpContracts(config: import("../types.ts").NotifyConfig) {
  const out: Record<string, NotifyHttpContract> = {}
  for (const [key, contract] of Object.entries(NOTIFY_HTTP_CONTRACTS)) {
    if (requirementSatisfied(config, capabilitiesForPath(contract.path))) out[key] = contract
  }
  return out
}
