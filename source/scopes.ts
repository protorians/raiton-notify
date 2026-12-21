import type {NotifyActor} from "./types.ts"
import {NOTIFY_ERRORS, NotifyError} from "./errors.ts"

export interface NotifyContext extends NotifyActor {
  scopes?: readonly string[]
}

const CONTRACT_SCOPES: Readonly<Record<string, readonly string[]>> = {
  "notify.send": ["notify:send"],
  "notify.get": ["notify:read"],
  "notify.list": ["notify:read"],
  "notify.delivery.record": ["notify:delivery:write"],
  "notify.template.create": ["notify:templates:write"],
  "notify.template.version": ["notify:templates:write"],
  "notify.template.deprecate": ["notify:templates:write"],
  "notify.templates.list": ["notify:templates:read"],
  "notify.templates.preview": ["notify:templates:read"],
  "notify.preference.set": ["notify:preferences:write"],
  "notify.preference.list": ["notify:preferences:read"],
  "notify.preference.unsubscribe": ["notify:preferences:write"],
  "notify.inbox": ["notify:inbox:read"],
  "notify.inbox.badge": ["notify:inbox:read"],
  "notify.inbox.read": ["notify:inbox:write"],
  "notify.inbox.archive": ["notify:inbox:write"],
  "notify.digest.create": ["notify:digest:write"],
  "notify.digest.run": ["notify:digest:write"],
  "notify.digest.list": ["notify:digest:read"],
  "notify.inbound.receive": ["notify:inbound:write"],
  "notify.inbound.list": ["notify:inbound:read"],
  "notify.channels.list": ["notify:read"],
  "notify.channel.update": ["notify:admin"],
  "notify.health": ["notify:read"],
  "notify.privacy.export": ["notify:privacy:read"],
  "notify.privacy.erase": ["notify:privacy:erase"],
  "notify.retention.run": ["notify:admin"],
}

export function scopesForContract(name: string): readonly string[] {
  return CONTRACT_SCOPES[name] ?? []
}

export function assertScopes(
  ctx: Pick<NotifyActor, "scopes">,
  required: readonly string[],
  details: {surface?: string; operation?: string} = {},
): void {
  if (required.length === 0) return
  const granted = new Set((ctx.scopes ?? []).map(String))
  const missing = required.filter(scope => !granted.has(scope))
  if (missing.length === 0) return
  throw new NotifyError(NOTIFY_ERRORS.PERMISSION_DENIED, {
    missing,
    required: [...required],
    surface: details.surface ?? "service",
    ...(details.operation ? {operation: details.operation} : {}),
  })
}

export function assertContractScopes(
  ctx: Pick<NotifyActor, "scopes">,
  name: string,
  surface = "cqrs",
): void {
  assertScopes(ctx, scopesForContract(name), {surface, operation: name})
}
