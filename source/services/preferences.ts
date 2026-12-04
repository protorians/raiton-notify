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
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import type {NotifyAuditService} from "./audit.ts"

export interface PreferenceServiceDeps {
  audit: NotifyAuditService
  now: () => number
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
}

const CHANNELS: ChannelType[] = ["email", "sms", "push", "in-app"]

function minuteOfDay(value: string): number {
  const [hour, minute] = value.split(":").map(Number)
  return hour * 60 + minute
}

function localMinute(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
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

  async set(input: PreferenceInput): Promise<Preference> {
    if (!input.userId?.trim()) throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "userId"})
    if (!CHANNELS.includes(input.channel)) {
      throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "channel", value: input.channel})
    }
    if (!input.category?.trim()) throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "category"})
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
    return this.adapter.listPreferences(filter)
  }

  async get(id: string, tenantId?: string): Promise<Preference> {
    const preference = await this.adapter.getPreference(id)
    if (!preference) throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_NOT_FOUND, {preferenceId: id})
    if (tenantId !== undefined && preference.tenantId !== tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {preferenceId: id})
    }
    return preference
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
    const when = new Date(input.at ?? this.deps.now())
    let preference = await this.adapter.findPreference({
      userId: input.userId,
      channel: input.channel,
      category: input.category,
      tenantId: input.tenantId,
      organizationId: input.organizationId,
    })
    preference ??= await this.adapter.findPreference({
      userId: input.userId,
      channel: input.channel,
      category: input.category,
      tenantId: input.tenantId,
    })
    preference ??= await this.adapter.findPreference({
      userId: input.userId,
      channel: input.channel,
      category: "*",
      tenantId: input.tenantId,
    })
    if (!preference && input.organizationId) {
      preference = await this.adapter.findPreference({
        userId: input.userId,
        channel: input.channel,
        category: input.category,
        tenantId: input.tenantId,
        organizationId: input.organizationId,
      })
    }
    const subscription = await this.adapter.findSubscription({
      userId: input.userId,
      category: input.category,
      tenantId: input.tenantId,
    })
    const locale = preference?.locale ?? this.config.defaultLocale
    const frozen = {
      preferenceId: preference?.id,
      enabled: preference?.enabled,
      quietHours: preference?.quietHours,
      subscription: subscription?.status,
      category: input.category,
      channel: input.channel,
      at: when.toISOString(),
    }
    if (subscription?.status === "unsubscribed") {
      return {allowed: false, channel: input.channel, reason: "unsubscribed", locale, frozen}
    }
    if (preference && !preference.enabled) {
      return {allowed: false, channel: input.channel, reason: "preference-disabled", locale, frozen}
    }
    const quietHours = preference?.quietHours ?? this.config.quietHours
    if (inQuietHours(quietHours, when) && input.priority !== "critical" && input.channel !== "in-app") {
      return {allowed: false, channel: input.channel, reason: "quiet-hours", locale, frozen}
    }
    return {allowed: true, channel: input.channel, reason: "allowed", locale, frozen}
  }

  async unsubscribe(input: {
    userId: string
    category: string
    channels?: ChannelType[]
    tenantId?: string
    actor?: {actorId?: string; correlationId?: string}
  }): Promise<Preference[]> {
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
      }))
    }
    const subscription = await this.adapter.findSubscription({
      userId: input.userId,
      category: input.category,
      tenantId: input.tenantId,
    })
    const now = new Date(this.deps.now()).toISOString()
    await this.adapter.saveSubscription({
      id: subscription?.id ?? randomUUID(),
      tenantId: input.tenantId,
      userId: input.userId,
      category: input.category,
      topic: subscription?.topic,
      status: "unsubscribed",
      proof: JSON.stringify({at: now, channels}),
      createdAt: subscription?.createdAt ?? now,
      updatedAt: now,
    })
    await this.deps.emit("NotifyUnsubscribed", {
      userId: input.userId,
      category: input.category,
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
  }
}
