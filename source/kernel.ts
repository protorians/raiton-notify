import {randomUUID} from "node:crypto"
import {CONTRACT_VERSION, resolveNotifyConfig} from "./config.ts"
import type {
  NotifyAdapter,
  NotifyConfig,
  NotifyConfigInput,
  NotifyEventContext,
  NotifyHealthCheck,
  NotifyHealthReport,
  NotifyModuleHooks,
} from "./types.ts"
import {NOTIFY_ERRORS, NotifyError} from "./errors.ts"
import {ADAPTER_OPERATIONS} from "./adapters/operations.ts"
import {assertSinglePackage} from "./instance.ts"
import {NotifyAuditService} from "./services/audit.ts"
import {ChannelService} from "./services/channels.ts"
import {DigestService} from "./services/digests.ts"
import {NotifyHookRegistry} from "./services/hooks.ts"
import {InboxService} from "./services/inbox.ts"
import {InboundService} from "./services/inbound.ts"
import {NotificationService} from "./services/notifications.ts"
import {PreferenceService} from "./services/preferences.ts"
import {createGovernedAdapter, NotifyGovernanceService} from "./services/privacy.ts"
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
  sleep?: (ms: number) => Promise<void>
  emit?: NotifyEventSink
  contractVersion?: string
  migrations?: {applied?: number; pending?: string[]}
}

export interface NotifyMigrationState {
  applied: number
  pending: string[]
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

function major(version: string | undefined): number | null {
  if (!version) return null
  const match = /^(\d+)\./.exec(version.trim())
  return match ? Number(match[1]) : null
}

export class NotifyKernel {
  readonly config: NotifyConfig
  readonly adapter: NotifyAdapter
  readonly store: NotifyAdapter
  readonly hooks: NotifyHookRegistry
  readonly audit: NotifyAuditService
  readonly channels: ChannelService
  readonly templates: TemplateService
  readonly preferences: PreferenceService
  readonly notifications: NotificationService
  readonly inbox: InboxService
  readonly digests: DigestService
  readonly inbound: InboundService
  readonly privacy: NotifyGovernanceService

  private readonly now: () => number
  private readonly listeners = new Map<string, Set<NotifyListener>>()
  private readonly sink?: NotifyEventSink
  private readonly inboundSecret?: string
  private readonly expectedContractVersion?: string
  private readonly migrations: NotifyMigrationState

  constructor(config: NotifyConfig, options: NotifyKernelOptions) {
    this.config = config
    this.adapter = options.adapter
    this.now = options.now ?? (() => Date.now())
    this.sink = options.emit
    this.inboundSecret = options.inboundSecret
    this.expectedContractVersion = options.contractVersion
    this.migrations = {
      applied: options.migrations?.applied ?? 0,
      pending: [...(options.migrations?.pending ?? [])],
    }
    this.hooks = new NotifyHookRegistry()
    this.store = createGovernedAdapter(options.adapter, config, this.hooks)
    this.audit = new NotifyAuditService(this.store, this.now)

    const emit = (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) =>
      this.emit(name, payload, context)
    const observe = async (metric: string, value: number, tags?: Record<string, string>) => {
      if (!config.observability.enabled) return
      await this.hooks.observe({metric, value, tags})
    }

    this.channels = new ChannelService(this.store, config, {
      audit: this.audit,
      hooks: this.hooks,
      now: this.now,
      emit,
      ...(options.sleep ? {sleep: options.sleep} : {}),
    })
    this.templates = new TemplateService(this.store, config, {audit: this.audit, hooks: this.hooks, now: this.now, emit})
    this.preferences = new PreferenceService(this.store, config, {audit: this.audit, hooks: this.hooks, now: this.now, emit})
    this.notifications = new NotificationService(this.store, config, {
      audit: this.audit,
      channels: this.channels,
      hooks: this.hooks,
      preferences: this.preferences,
      templates: this.templates,
      now: this.now,
      emit,
      observe,
    })
    this.inbox = new InboxService(this.store, config, {audit: this.audit, now: this.now, emit})
    this.digests = new DigestService(this.store, config, {
      audit: this.audit,
      hooks: this.hooks,
      preferences: this.preferences,
      now: this.now,
      emit,
    })
    this.inbound = new InboundService(this.store, config, {
      audit: this.audit,
      hooks: this.hooks,
      preferences: this.preferences,
      notifications: this.notifications,
      now: this.now,
      secret: options.inboundSecret,
      emit,
    })
    this.privacy = new NotifyGovernanceService(this.store, config, this.hooks, this.audit, this.now)
  }

  async initialize(): Promise<this> {
    this.validate()
    await this.channels.initialize()
    return this
  }

  validate(): this {
    assertSinglePackage()
    if (this.expectedContractVersion) {
      const expectedMajor = major(this.expectedContractVersion)
      const currentMajor = major(CONTRACT_VERSION)
      if (expectedMajor !== null && currentMajor !== null && expectedMajor !== currentMajor) {
        throw new NotifyError(NOTIFY_ERRORS.CONTRACT_INCOMPATIBLE, {
          contractVersion: this.expectedContractVersion,
          supported: CONTRACT_VERSION,
          hint: "Consultez docs/migration.md avant de démarrer avec cette version majeure.",
        })
      }
    }
    if (!this.adapter?.name) {
      throw new NotifyError(NOTIFY_ERRORS.ADAPTER_MISSING, {
        hint: "Passez MemoryNotifyAdapter ou un adaptateur ORM généré.",
      })
    }
    const missingOperations = ADAPTER_OPERATIONS.filter(operation => typeof (this.adapter as any)[operation] !== "function")
    if (missingOperations.length > 0) {
      throw new NotifyError(NOTIFY_ERRORS.ADAPTER_INCOMPLETE, {
        adapter: this.adapter.name,
        missing: missingOperations,
        hint: `Implémentez les opérations manquantes: ${missingOperations.join(", ")}.`,
      })
    }
    const supported = new Set(this.adapter.capabilities.map(capability => String(capability)))
    for (const capability of this.config.capabilities) {
      if (!supported.has(capability)) {
        throw new NotifyError(NOTIFY_ERRORS.ADAPTER_INCOMPLETE, {
          adapter: this.adapter.name,
          capability,
          supported: [...supported],
          missing: ADAPTER_OPERATIONS.filter(operation => typeof (this.adapter as any)[operation] !== "function"),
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
    if (this.config.observability.enabled) {
      await this.hooks.observe({
        metric: "notify.event",
        value: 1,
        tags: {
          event: name,
          ...(context?.tenantId ? {tenantId: context.tenantId} : {}),
        },
      })
    }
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
    const enabledChannels = (["email", "sms", "push", "in-app"] as const)
      .filter(channel => this.config.capabilities.includes(channel))

    checks.push({
      name: "adapter",
      status: this.adapter.name ? "pass" : "fail",
      message: `Adaptateur ${this.adapter.name} (${ADAPTER_OPERATIONS.length} opérations)`,
      remediation: this.adapter.name ? undefined : "Configurez un adaptateur de persistance.",
    })
    const missingProviders = channels.filter(channel =>
      channel.enabled
      && enabledChannels.includes(channel.type)
      && !providers.some(provider => provider.name === channel.provider),
    )
    const disabledProviders = channels.filter(channel =>
      channel.enabled
      && enabledChannels.includes(channel.type)
      && providers.some(provider => provider.name === channel.provider && provider.status === "disabled"),
    )
    if (enabledChannels.length > 0) {
      checks.push({
        name: "providers",
        status: missingProviders.length > 0 || disabledProviders.length > 0 ? "fail" : "pass",
        message: missingProviders.length > 0
          ? `${missingProviders.length} fournisseur(s) manquant(s)`
          : disabledProviders.length > 0
            ? `${disabledProviders.length} fournisseur(s) désactivé(s)`
            : `${providers.length} fournisseur(s)`,
        remediation: missingProviders.length > 0
          ? "Enregistrez un fournisseur pour chaque canal actif."
          : disabledProviders.length > 0
            ? "Réactivez le fournisseur ou basculez sur le fallback."
            : undefined,
      })
    }
    const degraded = providers.filter(provider => provider.status === "degraded")
    if (degraded.length > 0) {
      checks.push({
        name: "provider-health",
        status: "warn",
        message: `${degraded.length} fournisseur(s) dégradé(s)`,
        remediation: "Inspectez les erreurs et basculez sur le fallback si nécessaire.",
      })
    }
    if (this.config.capabilities.includes("templates")) {
      checks.push({
        name: "templates",
        status: templates.length > 0 ? "pass" : "warn",
        message: `${templates.length} template(s)`,
        remediation: templates.length > 0 ? undefined : "Créez un template avec `raiton notify template`.",
      })
    }
    if (enabledChannels.length > 0) {
      const failed = deliveries.filter(delivery => delivery.status === "failed")
      checks.push({
        name: "deliveries",
        status: failed.length === 0 ? "pass" : "warn",
        message: failed.length === 0 ? `${deliveries.length} livraison(s)` : `${failed.length} livraison(s) en échec`,
        remediation: failed.length === 0 ? undefined : "Inspectez les fournisseurs et les préférences.",
      })
      const quotaIssues: string[] = []
      const now = this.now()
      for (const channel of channels) {
        const limits = channel.limits
        if (!limits) continue
        const records = deliveries.filter(delivery => delivery.channel === channel.type && delivery.status !== "skipped")
        if (limits.perMinute) {
          const used = records.filter(delivery => now - Date.parse(delivery.createdAt) < 60_000).length
          if (used >= limits.perMinute) quotaIssues.push(`${channel.type}:perMinute=${used}/${limits.perMinute}`)
        }
        if (limits.perDay) {
          const used = records.filter(delivery => now - Date.parse(delivery.createdAt) < 86_400_000).length
          if (used >= limits.perDay) quotaIssues.push(`${channel.type}:perDay=${used}/${limits.perDay}`)
        }
      }
      checks.push({
        name: "quotas",
        status: quotaIssues.length > 0 ? "fail" : "pass",
        message: quotaIssues.length > 0 ? `Quota atteint (${quotaIssues.join(", ")})` : "Quotas dans les limites",
        remediation: quotaIssues.length > 0 ? "Relevez la limite du canal ou attendez la fenêtre suivante." : undefined,
      })
    }
    if (this.config.capabilities.includes("inbound")) {
      const secret = this.inboundSecret || process.env[this.config.inbound.secretEnv]
      checks.push({
        name: "inbound",
        status: secret ? "pass" : "fail",
        message: secret
          ? `${inbound.length} message(s) entrant(s)`
          : "Secret de webhook entrant absent",
        remediation: secret ? undefined : `Définissez ${this.config.inbound.secretEnv}.`,
      })
    }
    const pending = this.migrations.pending
    checks.push({
      name: "migrations",
      status: pending.length === 0 ? "pass" : "fail",
      message: pending.length === 0 ? "Aucune migration en attente" : `${pending.length} migration(s) en attente`,
      remediation: pending.length === 0 ? undefined : "Exécutez `raiton notify init` pour générer le plan, sans application automatique en production.",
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
      migrations: {applied: this.migrations.applied, pending: [...pending]},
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
  sleep?: (ms: number) => Promise<void>
  emit?: NotifyEventSink
  allowUnimplemented?: boolean
  contractVersion?: string
  migrations?: {applied?: number; pending?: string[]}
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
    sleep: options.sleep,
    emit: options.emit,
    contractVersion: options.contractVersion,
    migrations: options.migrations,
  })
  return kernel.initialize()
}
