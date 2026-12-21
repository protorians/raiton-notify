import {randomUUID} from "node:crypto"
import type {
  ChannelType,
  NotifyAdapter,
  NotifyConfig,
  NotifyEventContext,
  Preference,
  PreferenceDecision,
  PreferenceInput,
  QuietHours,
  Subscription,
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import {assertCapability} from "../capabilities.ts"
import {isValidLocale} from "../locale.ts"
import type {NotifyAuditService} from "./audit.ts"
import type {NotifyHookRegistry} from "./hooks.ts"

export interface PreferenceServiceDeps {
  audit: NotifyAuditService
  hooks?: NotifyHookRegistry
  now: () => number
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
}

const CHANNELS: ChannelType[] = ["email", "sms", "push", "in-app"]

function minuteOfDay(value: string): number {
  const [hour, minute] = value.split(":").map(Number)
  return hour * 60 + minute
}

function validTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", {timeZone}).format(new Date(0))
    return true
  } catch {
    return false
  }
}

function localMinute(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: validTimeZone(timeZone) ? timeZone : "UTC",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date)
  const hour = Number(parts.find(part => part.type === "hour")?.value ?? 0)
  const minute = Number(parts.find(part => part.type === "minute")?.value ?? 0)
  return hour * 60 + minute
}

export function inQuietHours(hours: QuietHours, at: Date): boolean {
  const current = localMinute(at, hours.timeZone)
  const start = minuteOfDay(hours.start)
  const end = minuteOfDay(hours.end)
  if (start === end) return false
  if (start < end) return current >= start && current < end
  return current >= start || current < end
}

export class PreferenceService {
  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly deps: PreferenceServiceDeps,
  ) {}

  private requireTenant(tenantId?: string): void {
    if (this.config.mode === "multi" && !tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {surface: "preferences"})
    }
  }

  async set(input: PreferenceInput & {internal?: boolean}): Promise<Preference> {
    if (!input.internal) {
      assertCapability(this.config, "preferences", {surface: "service", operation: "preference.set"})
    }
    this.requireTenant(input.tenantId)
    if (!input.userId?.trim()) throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "userId"})
    if (!CHANNELS.includes(input.channel)) {
      throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "channel", value: input.channel})
    }
    if (!input.category?.trim()) throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "category"})
    if (input.locale !== undefined && !isValidLocale(input.locale)) {
      throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "locale", value: input.locale})
    }
    if (input.quietHours) this.validateQuietHours(input.quietHours)
    const now = new Date(this.deps.now()).toISOString()
    const existing = await this.adapter.findPreference({
      userId: input.userId,
      channel: input.channel,
      category: input.category,
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })
    const preference: Preference = {
      id: existing?.id ?? randomUUID(),
      tenantId: input.tenantId,
      userId: input.userId,
      organizationId: input.organizationId,
      channel: input.channel,
      category: input.category,
      enabled: Boolean(input.enabled),
      locale: input.locale,
      quietHours: input.quietHours,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await this.adapter.savePreference(preference)
    await this.deps.audit.record({
      action: "preference.update",
      resource: "preference",
      resourceId: preference.id,
      context: {tenantId: input.tenantId, actorId: input.actor?.actorId, correlationId: input.actor?.correlationId},
      detail: {userId: input.userId, channel: input.channel, category: input.category, enabled: preference.enabled},
    })
    await this.deps.emit("NotifyPreferenceUpdated", {
      preferenceId: preference.id,
      userId: preference.userId,
      channel: preference.channel,
      category: preference.category,
      enabled: preference.enabled,
    }, {tenantId: input.tenantId, actorId: input.actor?.actorId})
    return preference
  }

  async list(filter: Parameters<NotifyAdapter["listPreferences"]>[0] = {}): Promise<Preference[]> {
    assertCapability(this.config, "preferences", {surface: "service", operation: "preference.list"})
    this.requireTenant(filter.tenantId)
    return this.adapter.listPreferences(filter)
  }

  async get(id: string, tenantId?: string): Promise<Preference> {
    assertCapability(this.config, "preferences", {surface: "service", operation: "preference.get"})
    this.requireTenant(tenantId)
    const preference = await this.adapter.getPreference(id)
    if (!preference) throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_NOT_FOUND, {preferenceId: id})
    if (tenantId !== undefined && preference.tenantId !== tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {preferenceId: id})
    }
    return preference
  }

  private async findPreference(
    userId: string,
    channel: ChannelType,
    category: string,
    tenantId?: string,
    organizationId?: string,
  ): Promise<Preference | null> {
    const lookup = (org?: string, cat = category) => this.adapter.findPreference({
      userId,
      channel,
      category: cat,
      tenantId,
      organizationId: org,
    })
    if (organizationId) {
      const orgSpecific = await lookup(organizationId)
      if (orgSpecific) return orgSpecific
    }
    const userGlobal = await lookup(undefined)
    if (userGlobal) return userGlobal
    if (organizationId) {
      const orgWildcard = await lookup(organizationId, "*")
      if (orgWildcard) return orgWildcard
    }
    return lookup(undefined, "*")
  }

  async decide(input: {
    userId: string
    channel: ChannelType
    category: string
    organizationId?: string
    tenantId?: string
    priority?: string
    at?: string
  }): Promise<PreferenceDecision> {
    // Preference decisions are always evaluated by the send pipeline, even
    // when the preference administration capability is disabled (FR-003).
    this.requireTenant(input.tenantId)
    const when = new Date(input.at ?? this.deps.now())
    const preference = await this.findPreference(
      input.userId,
      input.channel,
      input.category,
      input.tenantId,
      input.organizationId,
    )
    const subscription = await this.adapter.findSubscription({
      userId: input.userId,
      category: input.category,
      tenantId: input.tenantId,
    })
    const defaults = await this.deps.hooks?.organizationDefaults({
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })
    const locale = preference?.locale
      ?? (defaults?.locale && isValidLocale(defaults.locale) ? defaults.locale : undefined)
      ?? this.config.defaultLocale
    const quietHours = preference?.quietHours
      ?? (defaults?.timeZone ? {...this.config.quietHours, timeZone: defaults.timeZone} : this.config.quietHours)
    const frozen = {
      preferenceId: preference?.id,
      organizationId: input.organizationId,
      enabled: preference?.enabled,
      quietHours,
      timeZone: quietHours.timeZone,
      subscription: subscription?.status,
      category: input.category,
      channel: input.channel,
      locale,
      at: when.toISOString(),
    }
    if (subscription?.status === "unsubscribed") {
      return {allowed: false, channel: input.channel, reason: "unsubscribed", locale, frozen}
    }
    if (preference && !preference.enabled) {
      return {allowed: false, channel: input.channel, reason: "preference-disabled", locale, frozen}
    }
    if (inQuietHours(quietHours, when) && input.priority !== "critical" && input.channel !== "in-app") {
      return {allowed: false, channel: input.channel, reason: "quiet-hours", locale, frozen}
    }
    return {allowed: true, channel: input.channel, reason: "allowed", locale, frozen}
  }

  async subscribe(input: {
    userId: string
    category: string
    topic?: string
    proof?: string
    tenantId?: string
    actor?: {actorId?: string; correlationId?: string}
  }): Promise<Subscription> {
    assertCapability(this.config, "preferences", {surface: "service", operation: "preference.subscribe"})
    this.requireTenant(input.tenantId)
    if (!input.userId?.trim() || !input.category?.trim()) {
      throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "userId/category"})
    }
    const existing = await this.adapter.findSubscription({
      userId: input.userId,
      category: input.category,
      topic: input.topic,
      tenantId: input.tenantId,
    })
    const now = new Date(this.deps.now()).toISOString()
    const subscription: Subscription = {
      id: existing?.id ?? randomUUID(),
      tenantId: input.tenantId,
      userId: input.userId,
      category: input.category,
      topic: input.topic ?? existing?.topic,
      status: "subscribed",
      proof: input.proof ?? JSON.stringify({at: now, action: "opt-in"}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await this.adapter.saveSubscription(subscription)
    await this.deps.emit("NotifySubscriptionChanged", {
      subscriptionId: subscription.id,
      userId: subscription.userId,
      category: subscription.category,
      status: subscription.status,
    }, {tenantId: input.tenantId, actorId: input.actor?.actorId})
    return subscription
  }

  async unsubscribe(input: {
    userId: string
    category: string
    channels?: ChannelType[]
    tenantId?: string
    actor?: {actorId?: string; correlationId?: string}
    internal?: boolean
  }): Promise<Preference[]> {
    if (!input.internal) {
      assertCapability(this.config, "preferences", {surface: "service", operation: "preference.unsubscribe"})
    }
    this.requireTenant(input.tenantId)
    const channels = input.channels ?? CHANNELS
    const results: Preference[] = []
    for (const channel of channels) {
      results.push(await this.set({
        userId: input.userId,
        channel,
        category: input.category,
        enabled: false,
        tenantId: input.tenantId,
        actor: input.actor,
        ...(input.internal ? {internal: true} : {}),
      }))
    }
    const subscription = await this.adapter.findSubscription({
      userId: input.userId,
      category: input.category,
      tenantId: input.tenantId,
    })
    const now = new Date(this.deps.now()).toISOString()
    const saved: Subscription = {
      id: subscription?.id ?? randomUUID(),
      tenantId: input.tenantId,
      userId: input.userId,
      category: input.category,
      topic: subscription?.topic,
      status: "unsubscribed",
      proof: JSON.stringify({at: now, channels}),
      createdAt: subscription?.createdAt ?? now,
      updatedAt: now,
    }
    await this.adapter.saveSubscription(saved)
    await this.deps.emit("NotifyUnsubscribed", {
      userId: input.userId,
      category: input.category,
    }, {tenantId: input.tenantId, actorId: input.actor?.actorId})
    await this.deps.emit("NotifySubscriptionChanged", {
      subscriptionId: saved.id,
      userId: saved.userId,
      category: saved.category,
      status: saved.status,
    }, {tenantId: input.tenantId, actorId: input.actor?.actorId})
    return results
  }

  private validateQuietHours(value: QuietHours): void {
    for (const key of ["start", "end"] as const) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value[key])) {
        throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: `quietHours.${key}`, value: value[key]})
      }
    }
    if (!value.timeZone?.trim()) {
      throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "quietHours.timeZone"})
    }
    if (!validTimeZone(value.timeZone)) {
      throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "quietHours.timeZone", value: value.timeZone})
    }
  }
}
