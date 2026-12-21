import {randomUUID} from "node:crypto"
import type {
  Channel,
  ChannelType,
  NotificationProvider,
  NotifyAdapter,
  NotifyConfig,
  NotifyEventContext,
  OutboundMessage,
  ProviderRecord,
  ProviderResult,
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import {assertAnyCapability} from "../capabilities.ts"
import type {NotifyAuditService} from "./audit.ts"
import type {NotifyHookRegistry} from "./hooks.ts"

const CHANNEL_TYPES: ChannelType[] = ["email", "sms", "push", "in-app"]
const MINUTE_MS = 60_000
const DAY_MS = 86_400_000

export interface ChannelServiceDeps {
  audit: NotifyAuditService
  hooks: NotifyHookRegistry
  now: () => number
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
  sleep?: (ms: number) => Promise<void>
}

const defaultSleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`provider-timeout:${timeoutMs}ms`)), timeoutMs)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  }) as Promise<T>
}

/** Deterministic provider used for tests, demos and agent evaluations. */
export class MemoryNotificationProvider implements NotificationProvider {
  readonly channel: ChannelType
  readonly name: string

  constructor(channel: ChannelType) {
    this.channel = channel
    this.name = `memory-${channel}`
  }

  async send(message: OutboundMessage): Promise<ProviderResult> {
    return {ok: true, externalId: `${this.channel}-${message.notificationId}`, cost: 0}
  }
}

export class ChannelService {
  private readonly providers = new Map<string, NotificationProvider>()

  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly deps: ChannelServiceDeps,
  ) {
    for (const channel of CHANNEL_TYPES) {
      this.registerProvider(new MemoryNotificationProvider(channel))
    }
  }

  registerProvider(provider: NotificationProvider): void {
    this.providers.set(provider.name, provider)
  }

  getProvider(name: string): NotificationProvider | null {
    return this.providers.get(name) ?? null
  }

  listRegisteredProviders(): NotificationProvider[] {
    return [...this.providers.values()]
  }

  async initialize(): Promise<void> {
    const now = new Date(this.deps.now()).toISOString()
    for (const channel of CHANNEL_TYPES) {
      const existing = await this.adapter.listChannels({type: channel})
      if (existing.length === 0) {
        const configuration = this.config.channels[channel]
        const record: Channel = {
          id: randomUUID(),
          type: channel,
          provider: configuration.provider,
          enabled: configuration.enabled,
          fallback: [...configuration.fallback],
          limits: {},
          createdAt: now,
          updatedAt: now,
        }
        await this.adapter.saveChannel(record)
      }
      const providerName = this.config.channels[channel].provider
      if (!(await this.adapter.getProvider(providerName))) {
        const provider: ProviderRecord = {
          id: randomUUID(),
          name: providerName,
          channel,
          status: "active",
          rate: 0,
          errors: 0,
          createdAt: now,
          updatedAt: now,
        }
        await this.adapter.saveProvider(provider)
      }
    }
  }

  async getChannel(type: ChannelType, tenantId?: string): Promise<Channel> {
    const all = await this.adapter.listChannels({type})
    const scoped = tenantId !== undefined
      ? all.find(channel => channel.tenantId === tenantId)
      : undefined
    const channel = scoped ?? all.find(item => item.tenantId === undefined) ?? all[0]
    if (!channel) throw new NotifyError(NOTIFY_ERRORS.CHANNEL_UNKNOWN, {channel: type})
    return channel
  }

  async setChannel(input: {
    type: ChannelType
    enabled?: boolean
    provider?: string
    fallback?: ChannelType[]
    limits?: {perMinute?: number; perDay?: number}
    tenantId?: string
    actor?: {actorId?: string; correlationId?: string}
  }): Promise<Channel> {
    if (!CHANNEL_TYPES.includes(input.type)) {
      throw new NotifyError(NOTIFY_ERRORS.CHANNEL_UNKNOWN, {channel: input.type})
    }
    if (this.config.mode === "multi" && !input.tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {surface: "channels"})
    }
    if (input.fallback) {
      for (const fallback of input.fallback) {
        if (!CHANNEL_TYPES.includes(fallback)) {
          throw new NotifyError(NOTIFY_ERRORS.CHANNEL_UNKNOWN, {channel: fallback})
        }
        if (fallback === input.type) {
          throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field: "fallback", value: input.fallback})
        }
      }
    }
    for (const key of ["perMinute", "perDay"] as const) {
      const value = input.limits?.[key]
      if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
        throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field: `limits.${key}`, value})
      }
    }
    const now = new Date(this.deps.now()).toISOString()
    const [existing] = (await this.adapter.listChannels({type: input.type}))
      .filter(channel => channel.tenantId === input.tenantId)
    const channel: Channel = {
      id: existing?.id ?? randomUUID(),
      tenantId: input.tenantId,
      type: input.type,
      provider: input.provider ?? existing?.provider ?? this.config.channels[input.type].provider,
      enabled: input.enabled ?? existing?.enabled ?? this.config.channels[input.type].enabled,
      fallback: input.fallback ?? existing?.fallback ?? this.config.channels[input.type].fallback,
      limits: input.limits ?? existing?.limits,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await this.adapter.saveChannel(channel)
    await this.deps.audit.record({
      action: "channel.update",
      resource: "channel",
      resourceId: channel.id,
      context: {tenantId: input.tenantId, actorId: input.actor?.actorId, correlationId: input.actor?.correlationId},
      detail: {type: channel.type, enabled: channel.enabled, provider: channel.provider, fallback: channel.fallback},
    })
    return channel
  }

  async listChannels(tenantId?: string): Promise<Channel[]> {
    if (this.config.mode === "multi" && !tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {surface: "channels"})
    }
    return this.adapter.listChannels(tenantId === undefined ? {} : {tenantId})
  }

  async send(channel: ChannelType, message: OutboundMessage): Promise<ProviderResult> {
    assertAnyCapability(this.config, ["email", "sms", "push", "in-app"], {surface: "service", operation: `channel.${channel}`})
    if (!this.config.capabilities.includes(channel)) {
      throw new NotifyError(NOTIFY_ERRORS.CAPABILITY_DISABLED, {capability: channel, surface: "service"})
    }
    const configuration = await this.getChannel(channel, message.tenantId)
    if (!configuration.enabled) {
      throw new NotifyError(NOTIFY_ERRORS.CHANNEL_DISABLED, {channel})
    }
    const providerName = configuration.provider
    const provider = this.providers.get(providerName)
    if (!provider) {
      throw new NotifyError(NOTIFY_ERRORS.PROVIDER_MISSING, {channel, provider: providerName})
    }

    const record = await this.adapter.getProvider(providerName)
    if (record?.status === "disabled") {
      throw new NotifyError(NOTIFY_ERRORS.PROVIDER_UNAVAILABLE, {provider: providerName})
    }

    await this.assertQuota(channel, configuration, message.tenantId)

    let lastError = "unknown"
    let attempts = 0
    const sleep = this.deps.sleep ?? defaultSleep
    for (let attempt = 1; attempt <= this.config.retry.attempts; attempt += 1) {
      attempts = attempt
      try {
        const hooked = await withTimeout(
          Promise.resolve(this.deps.hooks.deliver(message)),
          this.config.retry.timeoutMs,
        )
        const result = hooked ?? await withTimeout(provider.send(message), this.config.retry.timeoutMs)
        if (result.ok) {
          await this.updateProvider(providerName, true)
          return {...result, attempts}
        }
        lastError = result.error ?? "provider-failed"
      } catch (error: any) {
        lastError = error?.message ?? String(error)
      }
      await this.updateProvider(providerName, false, lastError)
      if (attempt < this.config.retry.attempts && this.config.retry.backoffMs > 0) {
        await sleep(this.config.retry.backoffMs * attempt)
      }
    }
    return {ok: false, error: lastError, attempts}
  }

  async status(): Promise<Array<{channel: ChannelType; enabled: boolean; provider: string; status: string; errors: number}>> {
    const channels = await this.adapter.listChannels()
    return Promise.all(channels.map(async channel => {
      const provider = await this.adapter.getProvider(channel.provider)
      return {
        channel: channel.type,
        enabled: channel.enabled,
        provider: channel.provider,
        status: provider?.status ?? "missing",
        errors: provider?.errors ?? 0,
      }
    }))
  }

  private async assertQuota(channel: ChannelType, configuration: Channel, tenantId?: string): Promise<void> {
    const limits = configuration.limits
    if (!limits?.perMinute && !limits?.perDay) return
    const deliveries = (await this.adapter.listDeliveries({channel, tenantId}))
      .filter(delivery => delivery.status !== "skipped")
    const now = this.deps.now()
    if (limits.perMinute) {
      const used = deliveries.filter(delivery => now - Date.parse(delivery.createdAt) < MINUTE_MS).length
      if (used >= limits.perMinute) {
        throw new NotifyError(NOTIFY_ERRORS.RATE_LIMITED, {
          channel,
          dimension: "perMinute",
          limit: limits.perMinute,
          used,
        })
      }
    }
    if (limits.perDay) {
      const used = deliveries.filter(delivery => now - Date.parse(delivery.createdAt) < DAY_MS).length
      if (used >= limits.perDay) {
        throw new NotifyError(NOTIFY_ERRORS.BUDGET_EXCEEDED, {
          channel,
          dimension: "perDay",
          limit: limits.perDay,
          used,
        })
      }
    }
  }

  private async updateProvider(name: string, success: boolean, error?: string): Promise<void> {
    const provider = await this.adapter.getProvider(name)
    if (!provider) return
    const total = provider.rate + 1
    const errors = provider.errors + (success ? 0 : 1)
    await this.adapter.saveProvider({
      ...provider,
      rate: total,
      errors,
      status: errors > 0 && errors / total > 0.5 ? "degraded" : provider.status,
      lastError: success ? provider.lastError : error,
      updatedAt: new Date(this.deps.now()).toISOString(),
    })
  }
}
