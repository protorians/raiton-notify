import {defineTool} from "raiton/framework"
import type {ChannelType, NotificationStatus, NotifyConfig} from "../types.ts"
import {NotifyRuntime} from "../kernel.ts"
import {capabilitiesForMcp, enabledFor} from "../capabilities.ts"

function kernel() {
  return NotifyRuntime.require()
}

/**
 * Agent tools exposed when @raiton/agents or @raiton/ai is active.
 *
 * They are thin adapters over the same kernel services as REST/CLI and never
 * let a model bypass preferences, consent or tenant resolution.
 */
export const notifySendTool = defineTool({
  name: "notify.send",
  description: "Envoie une notification selon les préférences et le routage.",
  scopes: ["notify:send"],
  inputSchema: {
    type: "object",
    required: ["userId", "recipient", "category"],
    properties: {
      userId: {type: "string"},
      recipient: {type: "string"},
      category: {type: "string"},
      template: {type: "string"},
      channels: {type: "array", items: {type: "string"}},
      data: {type: "object"},
      locale: {type: "string"},
      tenantId: {type: "string"},
    },
  },
  async execute(input) {
    return kernel().notifications.send({
      userId: String(input.userId),
      recipient: String(input.recipient),
      category: String(input.category),
      template: input.template as string | undefined,
      channels: input.channels as ChannelType[] | undefined,
      data: input.data as Record<string, unknown> | undefined,
      locale: input.locale as string | undefined,
      tenantId: input.tenantId as string | undefined,
      actor: {actorId: "agent"},
    })
  },
})

export const notifyTemplatesTool = defineTool({
  name: "notify.templates",
  description: "Liste ou prévisualise les templates versionnés.",
  scopes: ["notify:templates:read"],
  inputSchema: {
    type: "object",
    properties: {
      template: {type: "string"},
      locale: {type: "string"},
      variables: {type: "object"},
      tenantId: {type: "string"},
    },
  },
  async execute(input) {
    if (input.template) {
      return kernel().templates.preview(String(input.template), {
        locale: input.locale as string | undefined,
        variables: input.variables as Record<string, unknown> | undefined,
      }, input.tenantId as string | undefined)
    }
    return kernel().templates.list({tenantId: input.tenantId as string | undefined})
  },
})

export const notifyStatusTool = defineTool({
  name: "notify.status",
  description: "Consulte le statut d'une notification et ses livraisons.",
  scopes: ["notify:read"],
  inputSchema: {
    type: "object",
    properties: {
      notificationId: {type: "string"},
      userId: {type: "string"},
      status: {type: "string"},
      tenantId: {type: "string"},
    },
  },
  async execute(input) {
    if (input.notificationId) {
      const notification = await kernel().notifications.get(String(input.notificationId), input.tenantId as string | undefined)
      return {notification, deliveries: await kernel().notifications.deliveries(notification.id, input.tenantId as string | undefined)}
    }
    return kernel().notifications.list({
      tenantId: input.tenantId as string | undefined,
      userId: input.userId as string | undefined,
      status: input.status as NotificationStatus | undefined,
    })
  },
})

export const notifyPreferencesTool = defineTool({
  name: "notify.preferences",
  description: "Lit ou met à jour les préférences autorisées.",
  scopes: ["notify:preferences:write"],
  inputSchema: {
    type: "object",
    required: ["userId"],
    properties: {
      userId: {type: "string"},
      channel: {type: "string"},
      category: {type: "string"},
      enabled: {type: "boolean"},
      locale: {type: "string"},
      tenantId: {type: "string"},
    },
  },
  async execute(input) {
    if (input.channel && input.category && input.enabled !== undefined) {
      return kernel().preferences.set({
        userId: String(input.userId),
        channel: input.channel as ChannelType,
        category: String(input.category),
        enabled: Boolean(input.enabled),
        locale: input.locale as string | undefined,
        tenantId: input.tenantId as string | undefined,
        actor: {actorId: "agent"},
      })
    }
    return kernel().preferences.list({
      userId: String(input.userId),
      channel: input.channel as ChannelType | undefined,
      category: input.category as string | undefined,
      tenantId: input.tenantId as string | undefined,
    })
  },
})

export const NOTIFY_AGENT_TOOLS = [
  notifySendTool,
  notifyTemplatesTool,
  notifyStatusTool,
  notifyPreferencesTool,
] as const

/** Agent tools exposed by the enabled capabilities of a configuration. */
export function notifyAgentTools(config: NotifyConfig) {
  return enabledFor(
    config,
    NOTIFY_AGENT_TOOLS,
    tool => tool.name,
    name => capabilitiesForMcp(name),
  )
}
