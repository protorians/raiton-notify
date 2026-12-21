import type {CapabilityId, NotifyConfig} from "./types.ts"
import {NOTIFY_ERRORS, NotifyError} from "./errors.ts"

export type CapabilitySurface = "rest" | "graphql" | "cqrs" | "cli" | "mcp" | "job" | "service" | "studio"

export type CapabilityRequirement =
  | {readonly allOf: readonly CapabilityId[]}
  | {readonly anyOf: readonly CapabilityId[]}

const allOf = (...capabilities: CapabilityId[]): CapabilityRequirement => ({allOf: capabilities})
const anyOf = (...capabilities: CapabilityId[]): CapabilityRequirement => ({anyOf: capabilities})

const CHANNEL_CAPABILITIES = ["email", "sms", "push", "in-app"] as const
const channels = anyOf(...CHANNEL_CAPABILITIES)

/**
 * Declarative capability map for every contract. A new surface cannot silently
 * bypass the gate: REST, GraphQL, MCP, CQRS, Studio and CLI reuse this map.
 */
export const CONTRACT_CAPABILITIES: Readonly<Record<string, CapabilityRequirement>> = {
  "notify.send": channels,
  "notify.get": channels,
  "notify.list": channels,
  "notify.delivery.record": channels,
  "notify.template.create": allOf("templates"),
  "notify.template.version": allOf("templates"),
  "notify.template.deprecate": allOf("templates"),
  "notify.templates.list": allOf("templates"),
  "notify.templates.preview": allOf("templates"),
  "notify.preference.set": allOf("preferences"),
  "notify.preference.list": allOf("preferences"),
  "notify.preference.unsubscribe": allOf("preferences"),
  "notify.inbox": allOf("in-app"),
  "notify.inbox.badge": allOf("in-app"),
  "notify.inbox.read": allOf("in-app"),
  "notify.inbox.archive": allOf("in-app"),
  "notify.digest.create": allOf("digests"),
  "notify.digest.run": allOf("digests"),
  "notify.digest.list": allOf("digests"),
  "notify.inbound.receive": allOf("inbound"),
  "notify.inbound.list": allOf("inbound"),
  "notify.channels.list": allOf("foundation"),
  "notify.channel.update": allOf("foundation"),
  "notify.health": allOf("foundation"),
  "notify.privacy.export": allOf("foundation"),
  "notify.privacy.erase": allOf("foundation"),
  "notify.retention.run": allOf("foundation"),
}

const PATH_CAPABILITIES: Array<{prefix: string; requirement: CapabilityRequirement}> = [
  {prefix: "/notify/health", requirement: allOf("foundation")},
  {prefix: "/notify/channels", requirement: allOf("foundation")},
  {prefix: "/notify/send", requirement: channels},
  {prefix: "/notify/status", requirement: channels},
  {prefix: "/notify/notifications", requirement: channels},
  {prefix: "/notify/deliveries", requirement: channels},
  {prefix: "/notify/templates", requirement: allOf("templates")},
  {prefix: "/notify/preferences", requirement: allOf("preferences")},
  {prefix: "/notify/inbox", requirement: allOf("in-app")},
  {prefix: "/notify/digests", requirement: allOf("digests")},
  {prefix: "/notify/inbound", requirement: allOf("inbound")},
  {prefix: "/notify/privacy", requirement: allOf("foundation")},
]

const CLI_CAPABILITIES: Readonly<Record<string, CapabilityRequirement>> = {
  init: allOf("foundation"),
  doctor: allOf("foundation"),
  capabilities: allOf("foundation"),
  generate: allOf("foundation"),
  privacy: allOf("foundation"),
  send: channels,
  template: allOf("templates"),
  preferences: allOf("preferences"),
  inbox: allOf("in-app"),
  digest: allOf("digests"),
  inbound: allOf("inbound"),
}

const MCP_CAPABILITIES: Readonly<Record<string, CapabilityRequirement>> = {
  "notify.send": channels,
  "notify.templates": allOf("templates"),
  "notify.status": channels,
  "notify.preferences": allOf("preferences"),
  "notify.preferences.unsubscribe": allOf("preferences"),
  "notify.inbox": allOf("in-app"),
}

const GRAPHQL_CAPABILITIES: Readonly<Record<string, CapabilityRequirement>> = {
  notification: channels,
  notifications: channels,
  templates: allOf("templates"),
  previewTemplate: allOf("templates"),
  preferences: allOf("preferences"),
  inbox: allOf("in-app"),
  digests: allOf("digests"),
  inbound: allOf("inbound"),
  channels: allOf("foundation"),
  health: allOf("foundation"),
  send: channels,
  createTemplate: allOf("templates"),
  addTemplateVersion: allOf("templates"),
  deprecateTemplate: allOf("templates"),
  updatePreference: allOf("preferences"),
  unsubscribe: allOf("preferences"),
  markInboxRead: allOf("in-app"),
  archiveInbox: allOf("in-app"),
  createDigest: allOf("digests"),
  runDigest: allOf("digests"),
  recordDeliveryEvent: channels,
}

export function capabilityEnabled(config: NotifyConfig, capability: CapabilityId): boolean {
  return capability === "foundation" || config.capabilities.includes(capability)
}

export function requirementSatisfied(config: NotifyConfig, requirement: CapabilityRequirement): boolean {
  if ("allOf" in requirement) return requirement.allOf.every(capability => capabilityEnabled(config, capability))
  return requirement.anyOf.some(capability => capabilityEnabled(config, capability))
}

export function missingCapabilities(config: NotifyConfig, requirement: CapabilityRequirement): CapabilityId[] {
  if ("allOf" in requirement) return requirement.allOf.filter(capability => !capabilityEnabled(config, capability))
  const enabled = requirement.anyOf.filter(capability => capabilityEnabled(config, capability))
  return enabled.length > 0 ? [] : [...requirement.anyOf]
}

export function capabilitiesForContract(name: string): CapabilityRequirement {
  return CONTRACT_CAPABILITIES[name] ?? allOf("foundation")
}

export function capabilitiesForMcp(tool: string): CapabilityRequirement {
  return MCP_CAPABILITIES[tool] ?? allOf("foundation")
}

export function capabilitiesForGraphql(field: string): CapabilityRequirement {
  return GRAPHQL_CAPABILITIES[field] ?? allOf("foundation")
}

export function capabilitiesForCli(command: string): CapabilityRequirement {
  return CLI_CAPABILITIES[command] ?? allOf("foundation")
}

function normalizePath(pathname: string): string {
  const clean = pathname.split("?")[0]!.replace(/\/+$/, "") || "/"
  const index = clean.indexOf("/notify/")
  if (index >= 0) return clean.slice(index)
  if (clean.endsWith("/notify")) return "/notify"
  return clean
}

export function capabilitiesForPath(pathname: string): CapabilityRequirement {
  const path = normalizePath(pathname)
  const match = [...PATH_CAPABILITIES]
    .sort((left, right) => right.prefix.length - left.prefix.length)
    .find(candidate => path === candidate.prefix || path.startsWith(`${candidate.prefix}/`))
  return match?.requirement ?? allOf("foundation")
}

export function assertRequirement(
  config: NotifyConfig,
  requirement: CapabilityRequirement,
  details: {surface: CapabilitySurface; operation?: string} = {surface: "service"},
): void {
  if (requirementSatisfied(config, requirement)) return
  const missing = missingCapabilities(config, requirement)
  throw new NotifyError(NOTIFY_ERRORS.CAPABILITY_DISABLED, {
    capabilities: missing,
    surface: details.surface,
    ...(details.operation ? {operation: details.operation} : {}),
    hint: `Activez ${missing.join(", ")} ou retirez l'appel de cette surface.`,
  })
}

export function assertCapability(
  config: NotifyConfig,
  capability: CapabilityId,
  details: {surface: CapabilitySurface; operation?: string} = {surface: "service"},
): void {
  assertRequirement(config, allOf(capability), details)
}

export function assertAnyCapability(
  config: NotifyConfig,
  capabilities: readonly CapabilityId[],
  details: {surface: CapabilitySurface; operation?: string} = {surface: "service"},
): void {
  assertRequirement(config, anyOf(...capabilities), details)
}

export function assertContractCapability(
  config: NotifyConfig,
  name: string,
  surface: CapabilitySurface = "cqrs",
): void {
  assertRequirement(config, capabilitiesForContract(name), {surface, operation: name})
}

export function assertPathCapability(
  config: NotifyConfig,
  pathname: string,
  surface: CapabilitySurface = "rest",
): void {
  assertRequirement(config, capabilitiesForPath(pathname), {surface, operation: pathname})
}

export function assertCliCapability(config: NotifyConfig, command: string): void {
  assertRequirement(config, capabilitiesForCli(command), {surface: "cli", operation: command})
}

export function assertMcpCapability(config: NotifyConfig, tool: string): void {
  assertRequirement(config, capabilitiesForMcp(tool), {surface: "mcp", operation: tool})
}

export function assertGraphqlCapability(config: NotifyConfig, field: string): void {
  assertRequirement(config, capabilitiesForGraphql(field), {surface: "graphql", operation: field})
}

/** Filter a list of contract/artifact names by enabled capabilities. */
export function enabledFor<T>(
  config: NotifyConfig,
  items: readonly T[],
  nameOf: (item: T) => string,
  requirementOf: (name: string) => CapabilityRequirement,
): T[] {
  return items.filter(item => requirementSatisfied(config, requirementOf(nameOf(item))))
}
