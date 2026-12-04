/**
 * Optional GraphQL surface metadata.
 *
 * Fields resolve through the same CQRS handlers and guards as REST and MCP; the
 * module never reimplements filtering, tenant resolution or masking here.
 */
export interface NotifyGraphqlField {
  field: string
  type: string
  contract: string
  args: string[]
  sensitive?: boolean
}

export const NOTIFY_GRAPHQL_FIELDS: readonly NotifyGraphqlField[] = [
  {field: "notification", type: "Notification", contract: "notify.get", args: ["notificationId"]},
  {field: "notifications", type: "NotificationPage", contract: "notify.list", args: ["userId", "status", "category"]},
  {field: "templates", type: "TemplatePage", contract: "notify.templates.list", args: ["name", "category"]},
  {field: "previewTemplate", type: "RenderedTemplate", contract: "notify.templates.preview", args: ["template", "locale", "variables"]},
  {field: "preferences", type: "PreferencePage", contract: "notify.preference.list", args: ["userId", "channel", "category"], sensitive: true},
  {field: "inbox", type: "InboxResult", contract: "notify.inbox", args: ["userId", "unreadOnly"]},
  {field: "digests", type: "DigestPage", contract: "notify.digest.list", args: ["userId", "status"]},
  {field: "inbound", type: "InboundPage", contract: "notify.inbound.list", args: ["status", "source"], sensitive: true},
  {field: "channels", type: "ChannelPage", contract: "notify.channels.list", args: []},
  {field: "health", type: "NotifyHealth", contract: "notify.health", args: []},
]
