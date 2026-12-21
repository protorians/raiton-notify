/**
 * Studio resources generated from the public notify contracts.
 *
 * Studio consumes this metadata instead of owning a second admin UI or a second
 * source of truth. Every action delegates to the same CQRS handler as REST, MCP
 * and the CLI.
 */
import type {NotifyConfig} from "../types.ts"
import {capabilitiesForContract, enabledFor} from "../capabilities.ts"

export interface NotifyStudioResource {
  name: string
  label: string
  contract: string
  list?: string
  detail?: string
  actions: string[]
  sensitive?: boolean
}

export const NOTIFY_STUDIO_RESOURCES: readonly NotifyStudioResource[] = [
  {
    name: "templates",
    label: "Templates",
    contract: "notify.templates.list",
    actions: ["notify.template.create", "notify.template.version", "notify.template.deprecate"],
  },
  {
    name: "notifications",
    label: "Notifications",
    contract: "notify.list",
    detail: "notify.get",
    actions: ["notify.send"],
  },
  {
    name: "deliveries",
    label: "Livraisons",
    contract: "notify.status",
    actions: ["notify.delivery.record"],
  },
  {
    name: "preferences",
    label: "Préférences",
    contract: "notify.preference.list",
    actions: ["notify.preference.set", "notify.preference.unsubscribe"],
    sensitive: true,
  },
  {
    name: "inbox",
    label: "Boîte in-app",
    contract: "notify.inbox",
    actions: ["notify.inbox.read", "notify.inbox.archive"],
  },
  {
    name: "digests",
    label: "Digests",
    contract: "notify.digest.list",
    actions: ["notify.digest.create", "notify.digest.run"],
  },
  {
    name: "inbound",
    label: "Webhooks entrants",
    contract: "notify.inbound.list",
    actions: ["notify.inbound.receive"],
    sensitive: true,
  },
  {
    name: "channels",
    label: "Canaux",
    contract: "notify.channels.list",
    actions: ["notify.channel.update"],
  },
  {
    name: "health",
    label: "Diagnostic",
    contract: "notify.health",
    actions: [],
  },
]

/** Studio resources filtered by enabled capabilities (FR-012, FR-024). */
export function notifyStudioResources(config: NotifyConfig): NotifyStudioResource[] {
  return enabledFor(
    config,
    NOTIFY_STUDIO_RESOURCES,
    resource => resource.contract,
    contract => capabilitiesForContract(contract),
  )
}
