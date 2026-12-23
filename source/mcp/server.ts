import {Hookable, McpArg, McpServer, McpTool} from "raiton/framework"
import type {ChannelType, NotificationPriority, NotificationStatus} from "../types.ts"
import {NotifyRuntime} from "../kernel.ts"
import {capabilitiesForMcp, requirementSatisfied} from "../capabilities.ts"

function kernel() {
  return NotifyRuntime.require()
}

/**
 * MCP surface of @raiton/notify.
 *
 * Tools declare scopes and audit annotations. They delegate to the same kernel
 * services as HTTP, CLI and Studio: authorization, preferences and tenant
 * resolution are not reimplemented here.
 */
@Hookable()
@McpServer({
  name: "notify",
  version: "0.1.0-beta.4",
  path: "/__raiton/mcp/notify",
  description: "Notifications multicanal : email, SMS, push, in-app, templates, préférences, digests et webhooks entrants.",
  exposeDestructive: true,
  rateLimitPerMinute: 60,
})
export class NotifyMcpServer {
  @McpTool({
    name: "notify.send",
    description: "Envoie une notification selon les préférences et le routage.",
    scopes: ["notify:send"],
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false},
  })
  async send(
    @McpArg("userId", "Identifiant du destinataire") userId: string,
    @McpArg("recipient", "Adresse, numéro ou jeton") recipient: string,
    @McpArg("category", "Catégorie de notification") category: string,
    @McpArg({name: "template", description: "Template à rendre", required: false}) template?: string,
    @McpArg({name: "channels", description: "Canaux demandés", required: false}) channels?: string[],
    @McpArg({name: "data", description: "Variables du template", required: false}) data?: Record<string, unknown>,
    @McpArg({name: "locale", description: "Locale", required: false}) locale?: string,
    @McpArg({name: "tenantId", description: "Tenant", required: false}) tenantId?: string,
  ) {
    return kernel().notifications.send({
      userId,
      recipient,
      category,
      template,
      channels: channels as ChannelType[] | undefined,
      data,
      locale,
      tenantId,
    })
  }

  @McpTool({
    name: "notify.templates",
    description: "Liste, prévisualise ou teste un template versionné.",
    scopes: ["notify:templates:read"],
    annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true},
  })
  async templates(
    @McpArg({name: "template", description: "Nom du template", required: false}) template?: string,
    @McpArg({name: "locale", description: "Locale", required: false}) locale?: string,
    @McpArg({name: "variables", description: "Variables", required: false}) variables?: Record<string, unknown>,
    @McpArg({name: "tenantId", description: "Tenant", required: false}) tenantId?: string,
  ) {
    if (template) return kernel().templates.preview(template, {locale, variables}, tenantId)
    return kernel().templates.list({tenantId})
  }

  @McpTool({
    name: "notify.status",
    description: "Consulte le statut d'une notification et ses livraisons.",
    scopes: ["notify:read"],
    annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true},
  })
  async status(
    @McpArg({name: "notificationId", description: "Notification", required: false}) notificationId?: string,
    @McpArg({name: "userId", description: "Destinataire", required: false}) userId?: string,
    @McpArg({name: "status", description: "Filtre de statut", required: false}) status?: string,
    @McpArg({name: "tenantId", description: "Tenant", required: false}) tenantId?: string,
  ) {
    if (notificationId) {
      const notification = await kernel().notifications.get(notificationId, tenantId)
      return {notification, deliveries: await kernel().notifications.deliveries(notificationId, tenantId)}
    }
    return kernel().notifications.list({
      tenantId,
      userId,
      status: status as NotificationStatus | undefined,
    })
  }

  @McpTool({
    name: "notify.preferences",
    description: "Lit ou met à jour les préférences autorisées d'un utilisateur.",
    scopes: ["notify:preferences:write"],
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false},
  })
  async preferences(
    @McpArg("userId", "Utilisateur") userId: string,
    @McpArg({name: "channel", description: "Canal", required: false}) channel?: string,
    @McpArg({name: "category", description: "Catégorie", required: false}) category?: string,
    @McpArg({name: "enabled", description: "Autoriser ou non", required: false}) enabled?: boolean,
    @McpArg({name: "locale", description: "Locale", required: false}) locale?: string,
    @McpArg({name: "tenantId", description: "Tenant", required: false}) tenantId?: string,
  ) {
    if (channel && category && enabled !== undefined) {
      return kernel().preferences.set({
        userId,
        channel: channel as ChannelType,
        category,
        enabled,
        locale,
        tenantId,
        actor: {actorId: "mcp"},
      })
    }
    return kernel().preferences.list({userId, channel: channel as ChannelType | undefined, category, tenantId})
  }

  @McpTool({
    name: "notify.preferences.unsubscribe",
    description: "Désabonne un utilisateur d'une catégorie avec preuve.",
    scopes: ["notify:preferences:write"],
    annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true},
  })
  async unsubscribe(
    @McpArg("userId", "Utilisateur") userId: string,
    @McpArg("category", "Catégorie") category: string,
    @McpArg({name: "tenantId", description: "Tenant", required: false}) tenantId?: string,
  ) {
    return kernel().preferences.unsubscribe({userId, category, tenantId, actor: {actorId: "mcp"}})
  }

  @McpTool({
    name: "notify.inbox",
    description: "Liste la boîte in-app et le badge d'un utilisateur.",
    scopes: ["notify:inbox:read"],
    annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true},
  })
  async inbox(
    @McpArg("userId", "Utilisateur") userId: string,
    @McpArg({name: "tenantId", description: "Tenant", required: false}) tenantId?: string,
    @McpArg({name: "unreadOnly", description: "Non lues uniquement", required: false}) unreadOnly?: boolean,
  ) {
    return kernel().inbox.list({userId, tenantId, unreadOnly})
  }
}

export type {NotificationPriority}

export const NOTIFY_MCP_TOOL_NAMES = [
  "notify.send",
  "notify.templates",
  "notify.status",
  "notify.preferences",
  "notify.preferences.unsubscribe",
  "notify.inbox",
] as const

/** MCP tool names exposed for a given configuration. */
export function notifyMcpTools(config: import("../types.ts").NotifyConfig): string[] {
  return NOTIFY_MCP_TOOL_NAMES.filter(name => requirementSatisfied(config, capabilitiesForMcp(name)))
}
