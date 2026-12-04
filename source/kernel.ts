import {randomUUID} from "node:crypto"
import {CONTRACT_VERSION, resolveNotifyConfig} from "./config.ts"
import type {
  CapabilityId,
  NotifyAdapter,
  NotifyConfig,
  NotifyConfigInput,
  NotifyEventContext,
  NotifyHealthCheck,
  NotifyHealthReport,
  NotifyModuleHooks,
} from "./types.ts"
import {NOTIFY_ERRORS, NotifyError} from "./errors.ts"
import {NotifyAuditService} from "./services/audit.ts"
import {ChannelService} from "./services/channels.ts"
import {DigestService} from "./services/digests.ts"
import {NotifyHookRegistry} from "./services/hooks.ts"
import {InboxService} from "./services/inbox.ts"
import {InboundService} from "./services/inbound.ts"
import {NotificationService} from "./services/notifications.ts"
import {PreferenceService} from "./services/preferences.ts"
import {TemplateService} from "./services/templates.ts"

export type NotifyListener = (
  name: string,
  payload: Record<string, unknown>,
  context?: NotifyEventContext,
) => void | Promise<void>

export type NotifyEventSink = (
  name: string,
  payload: Record<string, unknown>,
  context?: NotifyEventContext,
) => Promise<void>

export interface NotifyKernelOptions {
  adapter: NotifyAdapter
  inboundSecret?: string
  now?: () => number
  emit?: NotifyEventSink
}

/** Process-wide runtime used by CQRS handlers, HTTP controllers and the CLI. */
export class NotifyRuntime {
  private static currentKernel: NotifyKernel | null = null

  static use(kernel: NotifyKernel | null): void {
    NotifyRuntime.currentKernel = kernel
  }

  static get current(): NotifyKernel | null {
    return NotifyRuntime.currentKernel
  }

  static require(): NotifyKernel {
    if (!NotifyRuntime.currentKernel) {
      throw new NotifyError(NOTIFY_ERRORS.ADAPTER_MISSING, {
        hint: "Configurez NotifyPlugin ou appelez NotifyRuntime.use(kernel).",
      })
    }
    return NotifyRuntime.currentKernel
  }

  static reset(): void {
    NotifyRuntime.currentKernel = null
  }
}

export class NotifyKernel {
  readonly config: NotifyConfig
  readonly adapter: NotifyAdapter
  readonly hooks: NotifyHookRegistry
  readonly audit: NotifyAuditService
  readonly channels: ChannelService
  readonly templates: TemplateService
  readonly preferences: PreferenceService
  readonly notifications: NotificationService
  readonly inbox: InboxService
  readonly digests: DigestService
  readonly inbound: InboundService

  private readonly now: () => number
  private readonly listeners = new Map<string, Set<NotifyListener>>()
  private readonly sink?: NotifyEventSink
  private readonly inboundSecret?: string

  constructor(config: NotifyConfig, options: NotifyKernelOptions) {
    this.config = config
    this.adapter = options.adapter
    this.now = options.now ?? (() => Date.now())
    this.sink = options.emit
    this.inboundSecret = options.inboundSecret
    this.hooks = new NotifyHookRegistry()
    this.audit = new NotifyAuditService(this.adapter, this.now)

    const emit = (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) =>
      this.emit(name, payload, context)

    this.channels = new ChannelService(this.adapter, config, {audit: this.audit, hooks: this.hooks, now: this.now, emit})
    this.templates = new TemplateService(this.adapter, config, {audit: this.audit, hooks: this.hooks, now: this.now, emit})
    this.preferences = new PreferenceService(this.adapter, config, {audit: this.audit, now: this.now, emit})
    this.notifications = new NotificationService(this.adapter, config, {
      audit: this.audit,
      channels: this.channels,
      preferences: this.preferences,
      templates: this.templates,
      now: this.now,
      emit,
    })
    this.inbox = new InboxService(this.adapter, {now: this.now, emit})
    this.digests = new DigestService(this.adapter, config, {audit: this.audit, now: this.now, emit})
    this.inbound = new InboundService(this.adapter, config, {
      audit: this.audit,
      preferences: this.preferences,
      notifications: this.notifications,
      now: this.now,
      secret: options.inboundSecret,
      emit,
    })
  }

  async initialize(): Promise<this> {
    await this.channels.initialize()
    return this.validate()
  }

  validate(): this {
    const supported = new Set(this.adapter.capabilities.map(capability => String(capability)))
    for (const capability of this.config.capabilities) {
      if (capability === "foundation") continue
      if (!supported.has(capability)) {
        throw new NotifyError(NOTIFY_ERRORS.ADAPTER_INCOMPLETE, {
          adapter: this.adapter.name,
          capability,
          supported: [...supported],
        })
      }
    }
    if (this.config.capabilities.includes("inbound") && this.config.inbound.requireSignature) {
      const secret = this.inboundSecret ?? process.env[this.config.inbound.secretEnv]
      if (!secret) {
        throw new NotifyError(NOTIFY_ERRORS.SECRET_MISSING, {
          env: this.config.inbound.secretEnv,
          hint: "Définissez le secret du webhook entrant ou référencez-le via @raiton/vault.",
        })
      }
    }
    return this
  }

  on(name: string, listener: NotifyListener): () => void {
    const listeners = this.listeners.get(name) ?? new Set<NotifyListener>()
    listeners.add(listener)
    this.listeners.set(name, listeners)
    return () => listeners.delete(listener)
  }

  registerHooks(hooks: NotifyModuleHooks): () => void {
    return this.hooks.register(hooks)
  }

  async emit(name: string, payload: Record<string, unknown>, context?: NotifyEventContext): Promise<void> {
    const envelope = {
      eventId: randomUUID(),
      occurredAt: new Date(this.now()).toISOString(),
      tenantId: context?.tenantId,
      actorId: context?.actorId,
      correlationId: context?.correlationId,
      ...payload,
    }
    for (const listener of this.listeners.get(name) ?? []) {
      await listener(name, envelope, context)
    }
    if (this.sink) await this.sink(name, envelope, context)
  }

  async health(): Promise<NotifyHealthReport> {
    const channels = await this.adapter.listChannels()
    const providers = await this.adapter.listProviders()
    const templates = await this.adapter.listTemplates()
    const notifications = await this.adapter.listNotifications()
    const deliveries = await this.adapter.listDeliveries()
    const preferences = await this.adapter.listPreferences()
    const digests = await this.adapter.listDigests()
    const inbound = await this.adapter.listInbound()
    const checks: NotifyHealthCheck[] = []

    checks.push({
      name: "adapter",
      status: this.adapter.name ? "pass" : "fail",
      message: `Adaptateur ${this.adapter.name}`,
      remediation: this.adapter.name ? undefined : "Configurez un adaptateur de persistance.",
    })
    const disabled = channels.filter(channel => channel.enabled && !providers.some(provider => provider.name === channel.provider))
    checks.push({
      name: "providers",
      status: disabled.length > 0 ? "fail" : "pass",
      message: disabled.length > 0 ? `${disabled.length} fournisseur(s) manquant(s)` : `${providers.length} fournisseur(s)`,
      remediation: disabled.length > 0 ? "Enregistrez un fournisseur pour chaque canal actif." : undefined,
    })
    const degraded = providers.filter(provider => provider.status === "degraded")
    if (degraded.length > 0) {
      checks.push({
        name: "provider-health",
        status: "warn",
        message: `${degraded.length} fournisseur(s) dégradé(s)`,
        remediation: "Inspectez les erreurs et basculez sur le fallback si nécessaire.",
      })
    }
    checks.push({
      name: "templates",
      status: templates.length > 0 ? "pass" : "warn",
      message: `${templates.length} template(s)`,
      remediation: templates.length > 0 ? undefined : "Créez un template avec `raiton notify template`.",
    })
    const failed = deliveries.filter(delivery => delivery.status === "failed")
    checks.push({
      name: "deliveries",
      status: failed.length === 0 ? "pass" : "warn",
      message: failed.length === 0 ? `${deliveries.length} livraison(s)` : `${failed.length} livraison(s) en échec`,
      remediation: failed.length === 0 ? undefined : "Inspectez les fournisseurs et les préférences.",
    })
    if (this.config.capabilities.includes("inbound")) {
      checks.push({
        name: "inbound",
        status: this.inboundSecret || process.env[this.config.inbound.secretEnv] ? "pass" : "fail",
        message: this.inboundSecret || process.env[this.config.inbound.secretEnv]
          ? `${inbound.length} message(s) entrant(s)`
          : "Secret de webhook entrant absent",
        remediation: this.inboundSecret || process.env[this.config.inbound.secretEnv]
          ? undefined
          : `Définissez ${this.config.inbound.secretEnv}.`,
      })
    }
    const pending: string[] = []
    checks.push({
      name: "migrations",
      status: pending.length === 0 ? "pass" : "warn",
      message: pending.length === 0 ? "Aucune migration en attente" : `${pending.length} migration(s) en attente`,
      remediation: pending.length === 0 ? undefined : "Exécutez `raiton notify init` pour générer le plan.",
    })

    const status = checks.some(check => check.status === "fail")
      ? "unhealthy"
      : checks.some(check => check.status === "warn")
        ? "degraded"
        : "healthy"

    return {
      status,
      mode: this.config.mode,
      adapter: this.adapter.name,
      capabilities: [...this.config.capabilities],
      contractVersion: CONTRACT_VERSION,
      migrations: {applied: 0, pending},
      counts: {
        channels: channels.length,
        providers: providers.length,
        templates: templates.length,
        notifications: notifications.length,
        deliveries: deliveries.length,
        preferences: preferences.length,
        digests: digests.length,
        inbound: inbound.length,
      },
      checks,
    }
  }
}

export interface CreateNotifyKernelOptions {
  adapter?: NotifyAdapter
  inboundSecret?: string
  now?: () => number
  emit?: NotifyEventSink
  allowUnimplemented?: boolean
}

export async function createNotifyKernel(
  input: NotifyConfigInput = {},
  options: CreateNotifyKernelOptions = {},
): Promise<NotifyKernel> {
  const config = resolveNotifyConfig(input, {allowUnimplemented: options.allowUnimplemented})
  if (!options.adapter) {
    throw new NotifyError(NOTIFY_ERRORS.ADAPTER_MISSING, {
      hint: "Passez MemoryNotifyAdapter ou un adaptateur ORM généré.",
    })
  }
  const kernel = new NotifyKernel(config, {
    adapter: options.adapter,
    inboundSecret: options.inboundSecret,
    now: options.now,
    emit: options.emit,
  })
  return kernel.initialize()
}

export function capabilityEnabled(kernel: NotifyKernel, capability: CapabilityId): boolean {
  return kernel.config.capabilities.includes(capability)
}
