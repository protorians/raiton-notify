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
import type {NotifyAuditService} from "./audit.ts"
import type {NotifyHookRegistry} from "./hooks.ts"

export interface ChannelServiceDeps {
  audit: NotifyAuditService
  hooks: NotifyHookRegistry
  now: () => number
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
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
    return {ok: true, externalId: `${this.channel}-${message.notificationId}`}
  }
}

export class ChannelService {
  private readonly providers = new Map<string, NotificationProvider>()

  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly deps: ChannelServiceDeps,
  ) {
    for (const channel of ["email", "sms", "push", "in-app"] as ChannelType[]) {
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
    for (const channel of ["email", "sms", "push", "in-app"] as ChannelType[]) {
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

  async getChannel(type: ChannelType): Promise<Channel> {
    const [channel] = await this.adapter.listChannels({type})
    if (!channel) throw new NotifyError(NOTIFY_ERRORS.CHANNEL_UNKNOWN, {channel: type})
    return channel
  }

  async setChannel(input: {
    type: ChannelType
    enabled?: boolean
    provider?: string
    fallback?: ChannelType[]
    tenantId?: string
    actor?: {actorId?: string; correlationId?: string}
  }): Promise<Channel> {
    if (!["email", "sms", "push", "in-app"].includes(input.type)) {
      throw new NotifyError(NOTIFY_ERRORS.CHANNEL_UNKNOWN, {channel: input.type})
    }
    const now = new Date(this.deps.now()).toISOString()
    const [existing] = await this.adapter.listChannels({type: input.type, tenantId: input.tenantId})
    const channel: Channel = {
      id: existing?.id ?? randomUUID(),
      tenantId: input.tenantId,
      type: input.type,
      provider: input.provider ?? existing?.provider ?? this.config.channels[input.type].provider,
      enabled: input.enabled ?? existing?.enabled ?? this.config.channels[input.type].enabled,
      fallback: input.fallback ?? existing?.fallback ?? this.config.channels[input.type].fallback,
      limits: existing?.limits,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await this.adapter.saveChannel(channel)
    return channel
  }

  async listChannels(): Promise<Channel[]> {
    return this.adapter.listChannels()
  }

  async send(channel: ChannelType, message: OutboundMessage): Promise<ProviderResult> {
    const configuration = await this.getChannel(channel)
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

    let lastError = "unknown"
    for (let attempt = 1; attempt <= this.config.retry.attempts; attempt += 1) {
      try {
        const hooked = await this.deps.hooks.deliver(message)
        const result = hooked ?? await provider.send(message)
        if (result.ok) {
          await this.updateProvider(providerName, true)
          return result
        }
        lastError = result.error ?? "provider-failed"
      } catch (error: any) {
        lastError = error?.message ?? String(error)
      }
      await this.updateProvider(providerName, false, lastError)
    }
    return {ok: false, error: lastError}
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
