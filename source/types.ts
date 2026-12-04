/**
 * Public contracts of @raiton/notify.
 *
 * The module turns declared templates, preferences and channels into
 * multi-channel deliveries. It orchestrates the host Raiton runtime and never
 * reimplements auth, queues, events, storage or the schema-first contracts.
 */

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

export const CAPABILITIES = [
  "foundation",
  "email",
  "sms",
  "push",
  "in-app",
  "templates",
  "preferences",
  "digests",
  "inbound",
] as const

export type CapabilityId = (typeof CAPABILITIES)[number]

export const CAPABILITY_CODES = {
  foundation: "001",
  email: "002",
  sms: "003",
  push: "004",
  "in-app": "005",
  templates: "006",
  preferences: "007",
  digests: "008",
  inbound: "009",
} as const

export type CapabilityCode = (typeof CAPABILITY_CODES)[CapabilityId]
export type CapabilityInput = CapabilityId | CapabilityCode | string

export interface CapabilityDefinition {
  id: CapabilityId
  code: CapabilityCode
  label: string
  summary: string
  requires: readonly CapabilityId[]
  aliases: readonly string[]
  service: string | null
  routes: readonly string[]
  commands: readonly string[]
  mcpTools: readonly string[]
  events: readonly string[]
}

export const CAPABILITY_DEFINITIONS: readonly CapabilityDefinition[] = [
  {
    id: "foundation",
    code: "001",
    label: "Socle et configuration",
    summary: "Noyau, configuration validée, adaptateur, plugin Raiton, diagnostic et cycle de vie.",
    requires: [],
    aliases: ["core", "socle", "base"],
    service: "NotifyKernel",
    routes: ["/notify/health"],
    commands: ["init", "doctor", "capabilities", "generate"],
    mcpTools: [],
    events: ["NotifyStarted", "NotifyInstallationCompleted"],
  },
  {
    id: "email",
    code: "002",
    label: "Email",
    summary: "Envoi email via fournisseurs SMTP ou transactionnels, avec templates et fallback.",
    requires: ["foundation"],
    aliases: ["mail", "smtp"],
    service: "ChannelService",
    routes: ["/notify/send", "/notify/status"],
    commands: ["send"],
    mcpTools: ["notify.send", "notify.status"],
    events: ["NotifyQueued", "NotifySent", "NotifyFailed", "NotifyDelivered"],
  },
  {
    id: "sms",
    code: "003",
    label: "SMS",
    summary: "Envoi SMS via fournisseurs, routage par pays et opt-out.",
    requires: ["foundation"],
    aliases: ["text", "sms-provider"],
    service: "ChannelService",
    routes: ["/notify/send"],
    commands: ["send"],
    mcpTools: ["notify.send"],
    events: ["NotifyQueued", "NotifySent", "NotifyFailed"],
  },
  {
    id: "push",
    code: "004",
    label: "Push",
    summary: "Notifications push web, iOS et Android avec jetons d'appareil.",
    requires: ["foundation"],
    aliases: ["webpush", "apns", "fcm"],
    service: "ChannelService",
    routes: ["/notify/send", "/notify/devices"],
    commands: ["send"],
    mcpTools: ["notify.send"],
    events: ["NotifyQueued", "NotifySent", "NotifyFailed"],
  },
  {
    id: "in-app",
    code: "005",
    label: "Boîte in-app",
    summary: "Boîte de notifications, lecture, archivage et badge temps réel.",
    requires: ["foundation"],
    aliases: ["inbox", "notification-center"],
    service: "InboxService",
    routes: ["/notify/inbox", "/notify/inbox/read", "/notify/inbox/archive", "/notify/inbox/badge"],
    commands: ["inbox"],
    mcpTools: ["notify.status"],
    events: ["NotifyInboxRead", "NotifyInboxArchived"],
  },
  {
    id: "templates",
    code: "006",
    label: "Templates versionnés",
    summary: "Templates, versions immuables, variables typées, aperçu, test et dépréciation.",
    requires: ["email", "sms", "push"],
    aliases: ["template", "versions"],
    service: "TemplateService",
    routes: ["/notify/templates", "/notify/templates/version", "/notify/templates/preview", "/notify/templates/test"],
    commands: ["template"],
    mcpTools: ["notify.templates"],
    events: ["NotifyTemplateCreated", "NotifyTemplateVersionActivated", "NotifyTemplateDeprecated"],
  },
  {
    id: "preferences",
    code: "007",
    label: "Préférences",
    summary: "Préférences par utilisateur, organisation, canal, catégorie, langue et plage horaire.",
    requires: ["templates"],
    aliases: ["prefs", "consent", "quiet-hours"],
    service: "PreferenceService",
    routes: ["/notify/preferences", "/notify/preferences/update"],
    commands: ["preferences"],
    mcpTools: ["notify.preferences"],
    events: ["NotifyPreferenceUpdated", "NotifyUnsubscribed"],
  },
  {
    id: "digests",
    code: "008",
    label: "Digests",
    summary: "Agrégation, fenêtres d'envoi, résumés et désabonnement.",
    requires: ["preferences"],
    aliases: ["digest", "summary", "batch"],
    service: "DigestService",
    routes: ["/notify/digests", "/notify/digests/run"],
    commands: ["digest"],
    mcpTools: ["notify.status"],
    events: ["NotifyDigestCreated", "NotifyDigestSent"],
  },
  {
    id: "inbound",
    code: "009",
    label: "Webhooks entrants",
    summary: "Webhooks signés, anti-rejeu, parsing, routage et désabonnements.",
    requires: ["templates"],
    aliases: ["webhook", "inbound-webhook", "reply"],
    service: "InboundService",
    routes: ["/notify/inbound", "/notify/inbound/replay-check"],
    commands: ["inbound"],
    mcpTools: [],
    events: ["NotifyInboundReceived", "NotifyInboundRejected"],
  },
]

export const CAPABILITY_BY_ID: Readonly<Record<CapabilityId, CapabilityDefinition>> = Object.fromEntries(
  CAPABILITY_DEFINITIONS.map(definition => [definition.id, definition]),
) as Record<CapabilityId, CapabilityDefinition>

export const CAPABILITY_BY_CODE: Readonly<Record<string, CapabilityDefinition>> = Object.fromEntries(
  CAPABILITY_DEFINITIONS.map(definition => [definition.code, definition]),
) as Record<string, CapabilityDefinition>

/** Capabilities with a working implementation in this revision. */
export const IMPLEMENTED_CAPABILITIES: readonly CapabilityId[] = [...CAPABILITIES]

// ---------------------------------------------------------------------------
// Common value objects
// ---------------------------------------------------------------------------

export type NotifyMode = "single" | "multi"
export type ChannelType = "email" | "sms" | "push" | "in-app"
export type ProviderStatus = "active" | "degraded" | "disabled"
export type TemplateStatus = "draft" | "active" | "deprecated" | "archived"
export type NotificationStatus =
  | "queued"
  | "sending"
  | "sent"
  | "delivered"
  | "partial"
  | "failed"
  | "undeliverable"
  | "cancelled"
export type DeliveryStatus = "pending" | "sent" | "delivered" | "bounced" | "complained" | "failed" | "skipped"
export type DigestStatus = "pending" | "sent" | "cancelled" | "empty"
export type InboundStatus = "received" | "processed" | "rejected" | "duplicate"
export type SubscriptionStatus = "subscribed" | "unsubscribed" | "pending"
export type NotificationPriority = "low" | "normal" | "high" | "critical"
export type RenderFormat = "text" | "html"

export interface NotifyActor {
  actorId?: string
  tenantId?: string
  scopes?: readonly string[]
  correlationId?: string
}

export interface NotifyEventContext {
  tenantId?: string
  actorId?: string
  correlationId?: string
}

export interface QuietHours {
  start: string
  end: string
  timeZone: string
}

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

export interface Channel {
  id: string
  tenantId?: string
  type: ChannelType
  provider: string
  enabled: boolean
  fallback: ChannelType[]
  limits?: {perMinute?: number; perDay?: number}
  createdAt: string
  updatedAt: string
}

export interface ProviderRecord {
  id: string
  tenantId?: string
  name: string
  channel: ChannelType
  status: ProviderStatus
  rate: number
  errors: number
  lastError?: string
  createdAt: string
  updatedAt: string
}

export interface Template {
  id: string
  tenantId?: string
  name: string
  category: string
  channels: ChannelType[]
  variables: string[]
  currentVersion: string
  createdAt: string
  updatedAt: string
}

export interface TemplateVersion {
  id: string
  templateId: string
  tenantId?: string
  version: string
  subject?: string
  body: string
  format: RenderFormat
  locale?: string
  status: TemplateStatus
  variables: string[]
  activatedAt?: string
  deprecatedAt?: string
  sunsetAt?: string
  createdAt: string
  updatedAt: string
}

export interface Notification {
  id: string
  tenantId?: string
  userId: string
  recipient: string
  category: string
  priority: NotificationPriority
  channels: ChannelType[]
  locale: string
  data: Record<string, unknown>
  templateId?: string
  templateName?: string
  templateVersion?: string
  status: NotificationStatus
  frozenPreferences?: Record<string, unknown>
  readAt?: string
  archivedAt?: string
  createdAt: string
  updatedAt: string
}

export interface Delivery {
  id: string
  tenantId?: string
  notificationId: string
  channel: ChannelType
  provider: string
  status: DeliveryStatus
  attempt: number
  error?: string
  externalId?: string
  createdAt: string
  updatedAt: string
}

export interface Preference {
  id: string
  tenantId?: string
  userId: string
  organizationId?: string
  channel: ChannelType
  category: string
  enabled: boolean
  locale?: string
  quietHours?: QuietHours
  updatedAt: string
  createdAt: string
}

export interface Digest {
  id: string
  tenantId?: string
  userId: string
  category: string
  windowStart: string
  windowEnd: string
  status: DigestStatus
  notificationIds: string[]
  summary?: string
  createdAt: string
  updatedAt: string
  sentAt?: string
}

export interface Subscription {
  id: string
  tenantId?: string
  userId: string
  category: string
  topic?: string
  status: SubscriptionStatus
  proof?: string
  createdAt: string
  updatedAt: string
}

export interface InboundMessage {
  id: string
  tenantId?: string
  source: string
  category: "reply" | "bounce" | "complaint" | "unsubscribe" | "unknown"
  signatureValid: boolean
  payload: Record<string, unknown>
  status: InboundStatus
  receivedAt: string
  processedAt?: string
}

export interface NotifyAuditEntry {
  id: string
  tenantId?: string
  action: string
  actorId?: string
  correlationId?: string
  resource: string
  resourceId?: string
  outcome: "success" | "failure" | "denied"
  detail?: Record<string, unknown>
  createdAt: string
}

// ---------------------------------------------------------------------------
// Provider contract
// ---------------------------------------------------------------------------

export interface OutboundMessage {
  notificationId: string
  channel: ChannelType
  to: string
  subject?: string
  body: string
  data: Record<string, unknown>
  locale: string
}

export interface ProviderResult {
  ok: boolean
  externalId?: string
  error?: string
}

export interface NotificationProvider {
  readonly name: string
  readonly channel: ChannelType
  send(message: OutboundMessage): Promise<ProviderResult>
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

export interface ChannelFilter {
  tenantId?: string
  type?: ChannelType
  enabled?: boolean
}

export interface ProviderFilter {
  channel?: ChannelType
  status?: ProviderStatus
}

export interface TemplateFilter {
  tenantId?: string
  name?: string
  category?: string
}

export interface NotificationFilter {
  tenantId?: string
  userId?: string
  status?: NotificationStatus
  category?: string
  channel?: ChannelType
}

export interface DeliveryFilter {
  tenantId?: string
  notificationId?: string
  channel?: ChannelType
  status?: DeliveryStatus
}

export interface PreferenceFilter {
  tenantId?: string
  userId?: string
  organizationId?: string
  channel?: ChannelType
  category?: string
  enabled?: boolean
}

export interface DigestFilter {
  tenantId?: string
  userId?: string
  status?: DigestStatus
}

export interface SubscriptionFilter {
  tenantId?: string
  userId?: string
  category?: string
  status?: SubscriptionStatus
}

export interface InboundFilter {
  tenantId?: string
  status?: InboundStatus
  source?: string
}

export interface AuditFilter {
  tenantId?: string
  action?: string
  actorId?: string
  limit?: number
}

// ---------------------------------------------------------------------------
// Inputs and results
// ---------------------------------------------------------------------------

export interface TemplateInput {
  name: string
  category: string
  channels: ChannelType[]
  body: string
  subject?: string
  format?: RenderFormat
  locale?: string
  version?: string
  variables?: string[]
  tenantId?: string
  actor?: NotifyActor
}

export interface TemplateVersionInput {
  template: string
  body: string
  subject?: string
  format?: RenderFormat
  locale?: string
  version?: string
  variables?: string[]
  activate?: boolean
  sunsetAt?: string
  tenantId?: string
  actor?: NotifyActor
}

export interface RenderOptions {
  version?: string
  locale?: string
  variables?: Record<string, unknown>
  strict?: boolean
}

export interface RenderedTemplate {
  template: string
  version: string
  subject?: string
  body: string
  locale: string
  missing: string[]
  deprecated: boolean
  sunsetAt?: string
}

export interface SendInput {
  userId: string
  recipient: string
  category: string
  template?: string
  version?: string
  channels?: ChannelType[]
  priority?: NotificationPriority
  locale?: string
  data?: Record<string, unknown>
  tenantId?: string
  actor?: NotifyActor
  at?: string
}

export interface SendResult {
  notification: Notification
  deliveries: Delivery[]
  rendered?: RenderedTemplate
  status: NotificationStatus
  reason?: string
}

export interface PreferenceInput {
  userId: string
  organizationId?: string
  channel: ChannelType
  category: string
  enabled: boolean
  locale?: string
  quietHours?: QuietHours
  tenantId?: string
  actor?: NotifyActor
}

export interface PreferenceDecision {
  allowed: boolean
  channel: ChannelType
  reason: string
  locale: string
  frozen: Record<string, unknown>
}

export interface InboxQuery {
  userId: string
  tenantId?: string
  unreadOnly?: boolean
  archived?: boolean
  limit?: number
}

export interface InboxResult {
  items: Array<{notification: Notification; deliveries: Delivery[]}>
  unread: number
}

export interface DigestInput {
  userId: string
  category: string
  windowStart?: string
  windowEnd?: string
  tenantId?: string
  actor?: NotifyActor
}

export interface InboundInput {
  source: string
  payload: Record<string, unknown>
  raw?: string
  signature?: string
  timestamp?: string
  eventId?: string
  tenantId?: string
}

export interface InboundResult {
  message: InboundMessage
  action: string
}

export interface DeliveryEventInput {
  deliveryId?: string
  notificationId?: string
  channel: ChannelType
  status: DeliveryStatus
  externalId?: string
  error?: string
  tenantId?: string
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface NotifyConfigInput {
  mode?: NotifyMode
  capabilities?: CapabilityInput[]
  defaultLocale?: string
  defaultChannels?: ChannelType[]
  channels?: Partial<Record<ChannelType, {enabled?: boolean; provider?: string; fallback?: ChannelType[]}>>
  templates?: {
    strict?: boolean
    allowDeprecated?: boolean
  }
  retry?: {
    attempts?: number
    backoffMs?: number
  }
  quietHours?: QuietHours
  digests?: {
    windowMinutes?: number
    maxItems?: number
  }
  inbound?: {
    secretEnv?: string
    toleranceSeconds?: number
    antiReplayTtlSeconds?: number
    requireSignature?: boolean
  }
  providers?: {
    email?: {provider?: string}
    sms?: {provider?: string}
    push?: {provider?: string}
    "in-app"?: {provider?: string}
  }
  persistence?: {
    orm?: string | null
    dialect?: string
    directory?: string
  }
}

export interface NotifyConfig {
  mode: NotifyMode
  capabilities: CapabilityId[]
  defaultLocale: string
  defaultChannels: ChannelType[]
  channels: Record<ChannelType, {enabled: boolean; provider: string; fallback: ChannelType[]}>
  templates: {
    strict: boolean
    allowDeprecated: boolean
  }
  retry: {
    attempts: number
    backoffMs: number
  }
  quietHours: QuietHours
  digests: {
    windowMinutes: number
    maxItems: number
  }
  inbound: {
    secretEnv: string
    toleranceSeconds: number
    antiReplayTtlSeconds: number
    requireSignature: boolean
  }
  providers: Record<ChannelType, {provider: string}>
  persistence: {
    orm: string | null
    dialect: string
    directory: string
  }
}

// ---------------------------------------------------------------------------
// Adapter contract (ORM-agnostic)
// ---------------------------------------------------------------------------

export interface NotifyAdapter {
  readonly name: string
  readonly capabilities: readonly string[]

  saveChannel(channel: Channel): Promise<void>
  getChannel(id: string): Promise<Channel | null>
  listChannels(filter?: ChannelFilter): Promise<Channel[]>

  saveProvider(provider: ProviderRecord): Promise<void>
  getProvider(name: string): Promise<ProviderRecord | null>
  listProviders(filter?: ProviderFilter): Promise<ProviderRecord[]>

  saveTemplate(template: Template): Promise<void>
  getTemplate(id: string): Promise<Template | null>
  findTemplate(name: string, tenantId?: string): Promise<Template | null>
  listTemplates(filter?: TemplateFilter): Promise<Template[]>

  saveTemplateVersion(version: TemplateVersion): Promise<void>
  getTemplateVersion(id: string): Promise<TemplateVersion | null>
  findTemplateVersion(templateId: string, version: string): Promise<TemplateVersion | null>
  listTemplateVersions(templateId?: string): Promise<TemplateVersion[]>

  saveNotification(notification: Notification): Promise<void>
  getNotification(id: string): Promise<Notification | null>
  listNotifications(filter?: NotificationFilter): Promise<Notification[]>

  saveDelivery(delivery: Delivery): Promise<void>
  getDelivery(id: string): Promise<Delivery | null>
  listDeliveries(filter?: DeliveryFilter): Promise<Delivery[]>

  savePreference(preference: Preference): Promise<void>
  getPreference(id: string): Promise<Preference | null>
  findPreference(input: {userId: string; channel: ChannelType; category: string; tenantId?: string; organizationId?: string}): Promise<Preference | null>
  listPreferences(filter?: PreferenceFilter): Promise<Preference[]>

  saveDigest(digest: Digest): Promise<void>
  getDigest(id: string): Promise<Digest | null>
  listDigests(filter?: DigestFilter): Promise<Digest[]>

  saveSubscription(subscription: Subscription): Promise<void>
  getSubscription(id: string): Promise<Subscription | null>
  findSubscription(input: {userId: string; category: string; topic?: string; tenantId?: string}): Promise<Subscription | null>
  listSubscriptions(filter?: SubscriptionFilter): Promise<Subscription[]>

  saveInbound(message: InboundMessage): Promise<void>
  getInbound(id: string): Promise<InboundMessage | null>
  findInboundEvent(eventId: string): Promise<InboundMessage | null>
  listInbound(filter?: InboundFilter): Promise<InboundMessage[]>

  appendAudit(entry: NotifyAuditEntry): Promise<void>
  listAudit(filter?: AuditFilter): Promise<NotifyAuditEntry[]>
}

// ---------------------------------------------------------------------------
// Hooks, health and module surface
// ---------------------------------------------------------------------------

export interface NotifyModuleHooks {
  renderTemplate?: (input: {
    template: string
    version: string
    locale: string
    variables: Record<string, unknown>
  }) => {subject?: string; body: string} | null
  deliver?: (message: OutboundMessage) => Promise<ProviderResult | null>
}

export interface NotifyHealthCheck {
  name: string
  status: "pass" | "warn" | "fail"
  message: string
  remediation?: string
}

export interface NotifyHealthReport {
  status: "healthy" | "degraded" | "unhealthy"
  mode: NotifyMode
  adapter: string
  capabilities: CapabilityId[]
  contractVersion: string
  migrations: {applied: number; pending: string[]}
  counts: {
    channels: number
    providers: number
    templates: number
    notifications: number
    deliveries: number
    preferences: number
    digests: number
    inbound: number
  }
  checks: NotifyHealthCheck[]
}
