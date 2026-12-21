import fs from "node:fs"
import path from "node:path"
import {MemoryNotifyAdapter} from "../adapters/memory.ts"
import {NotifyKernel, NotifyRuntime, createNotifyKernel} from "../kernel.ts"
import {
  CAPABILITY_DEFINITIONS,
  IMPLEMENTED_CAPABILITIES,
  type ChannelType,
  type NotificationPriority,
  type NotifyConfigInput,
  type RenderFormat,
} from "../types.ts"
import {
  CONFIG_FILE,
  PRESETS,
  loadProjectConfig,
  presetConfig,
  resolveNotifyConfig,
  writeProjectConfig,
  type Preset,
} from "../config.ts"
import {planPersistence, writePersistence, type Dialect, type Orm} from "../persistence/generator.ts"
import {NOTIFY_ERRORS, NotifyError, toNotifyError} from "../errors.ts"

export interface CliResult {
  code: number
  message?: string
  data?: unknown
}

function splitList(value: unknown): string[] | undefined {
  if (Array.isArray(value)) return value.map(String)
  if (typeof value !== "string" || !value.trim()) return undefined
  return value.split(",").map(item => item.trim()).filter(Boolean)
}

function parseJson(value: unknown): any {
  if (value === undefined || value === null || value === "") return undefined
  if (typeof value !== "string") return value
  return JSON.parse(value)
}

function failure(error: unknown): CliResult {
  const normalized = toNotifyError(error)
  return {
    code: normalized.status >= 500 ? 2 : 1,
    message: `${normalized.code}: ${normalized.message}`,
    data: normalized.toJSON(),
  }
}

export class NotifyCliService {
  private cachedKernel: NotifyKernel | null = null

  constructor(private readonly workdir: string = process.cwd()) {}

  private async input(): Promise<NotifyConfigInput> {
    return loadProjectConfig(this.workdir)
  }

  reset(): void {
    this.cachedKernel = null
    NotifyRuntime.reset()
  }

  async kernel(input?: NotifyConfigInput): Promise<NotifyKernel> {
    if (!input && this.cachedKernel) {
      NotifyRuntime.use(this.cachedKernel)
      return this.cachedKernel
    }
    const config = resolveNotifyConfig(input ?? await this.input())
    const pending: string[] = []
    if (config.persistence.orm) {
      const directory = path.resolve(this.workdir, config.persistence.directory)
      for (const file of ["schema.sql", "adapter.ts"]) {
        if (!fs.existsSync(path.join(directory, file))) pending.push(`persistence:${config.persistence.orm}/${file}`)
      }
    }
    const kernel = await createNotifyKernel(config, {
      adapter: new MemoryNotifyAdapter(),
      migrations: {pending},
    })
    this.cachedKernel = kernel
    NotifyRuntime.use(kernel)
    return kernel
  }

  async init(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const preset = (options.preset ?? "local") as Preset
      if (!PRESETS.includes(preset)) {
        throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field: "preset", value: preset, allowed: PRESETS})
      }
      const capabilities = splitList(options.capabilities)
      const channels = splitList(options.channels)
      const input: NotifyConfigInput = {
        ...presetConfig(preset),
        ...(capabilities ? {capabilities} : {}),
        ...(channels ? {defaultChannels: channels as ChannelType[]} : {}),
        ...(options.mode ? {mode: options.mode as NotifyConfigInput["mode"]} : {}),
        ...(options.locale ? {defaultLocale: String(options.locale)} : {}),
        ...(options.orm || options.dialect || options.directory
          ? {
              persistence: {
                ...(options.orm ? {orm: String(options.orm)} : {}),
                ...(options.dialect ? {dialect: options.dialect} : {}),
                ...(options.directory ? {directory: String(options.directory)} : {}),
              },
            }
          : {}),
      }
      const config = resolveNotifyConfig(input)
      const target = path.resolve(this.workdir, CONFIG_FILE)
      if (fs.existsSync(target) && !options.force) {
        throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {
          file: CONFIG_FILE,
          hint: "Utilisez --force pour remplacer la configuration existante.",
        })
      }
      if (fs.existsSync(target) && options.force && !options.yes && !options.dryRun) {
        throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {
          file: CONFIG_FILE,
          hint: "Confirmez le remplacement avec --yes (ou utilisez --dry-run).",
        })
      }
      const files: string[] = []
      if (!options.dryRun) {
        files.push(writeProjectConfig(this.workdir, config))
        const plan = planPersistence({
          orm: options.orm as Orm | undefined,
          dialect: options.dialect as Dialect | undefined,
          directory: config.persistence.directory,
        })
        files.push(...writePersistence(plan, this.workdir))
      }
      this.reset()
      return {
        code: 0,
        message: options.dryRun
          ? `Configuration prête (${config.capabilities.join(", ")}), aucune écriture.`
          : `@raiton/notify initialisé : ${config.capabilities.join(", ")}.`,
        data: {
          config: CONFIG_FILE,
          capabilities: config.capabilities,
          channels: config.defaultChannels,
          adapter: options.adapter ?? "memory",
          files: options.dryRun ? [] : files,
          dryRun: Boolean(options.dryRun),
        },
      }
    } catch (error) {
      return failure(error)
    }
  }

  async doctor(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const health = await kernel.health()
      const failed = health.checks.filter(check => check.status === "fail")
      return {
        code: failed.length === 0 ? 0 : 2,
        message: failed.length === 0
          ? `Notifications saines (${health.adapter}, ${health.counts.templates} template(s), ${health.counts.deliveries} livraison(s)).`
          : `Diagnostic en échec : ${failed.map(check => check.name).join(", ")}.`,
        data: health,
      }
    } catch (error) {
      return failure(error)
    }
  }

  async capabilities(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const config = resolveNotifyConfig(await this.input(), {allowUnimplemented: true})
      const enabled = new Set(config.capabilities)
      const data = CAPABILITY_DEFINITIONS.map(definition => ({
        id: definition.id,
        code: definition.code,
        label: definition.label,
        requires: definition.requires,
        implemented: IMPLEMENTED_CAPABILITIES.includes(definition.id),
        enabled: enabled.has(definition.id),
      }))
      return {code: 0, data}
    } catch (error) {
      return failure(error)
    }
  }

  async send(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const result = await kernel.notifications.send({
        userId: String(options.user ?? options.userId ?? "cli-user"),
        recipient: String(options.to ?? options.recipient ?? ""),
        category: String(options.category ?? "transactional"),
        template: options.template,
        channels: splitList(options.channels) as ChannelType[] | undefined,
        priority: options.priority as NotificationPriority | undefined,
        locale: options.locale,
        data: parseJson(options.data) ?? {},
        tenantId: options.tenant,
        actor: {actorId: "cli"},
      })
      return {
        code: result.status === "failed" || result.status === "undeliverable" ? 1 : 0,
        message: `Notification ${result.notification.id} : ${result.status}.`,
        data: result,
      }
    } catch (error) {
      return failure(error)
    }
  }

  async template(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const action = String(options.action ?? "list")
      if (action === "list") {
        const data = await kernel.templates.list({tenantId: options.tenant})
        return {code: 0, data}
      }
      if (action === "preview" || action === "test") {
        if (!options.name) throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_NOT_FOUND, {field: "name"})
        const rendered = await kernel.templates.preview(String(options.name), {
          locale: options.locale,
          variables: parseJson(options.data) ?? {},
        }, options.tenant)
        return {code: 0, data: rendered, message: rendered.body}
      }
      if (action === "deprecate") {
        if (!options.name || !options.version) {
          throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: "name/version"})
        }
        const data = await kernel.templates.deprecate({
          template: String(options.name),
          version: String(options.version),
          sunsetAt: options.sunsetAt,
          tenantId: options.tenant,
          actor: {actorId: "cli"},
        })
        return {code: 0, message: `Version ${data.version} dépréciée.`, data}
      }
      if (action === "version") {
        if (!options.name) throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_NOT_FOUND, {field: "name"})
        if (!options.body) throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: "body"})
        const data = await kernel.templates.addVersion({
          template: String(options.name),
          body: String(options.body),
          subject: options.subject,
          format: options.format as RenderFormat | undefined,
          locale: options.locale,
          version: options.version,
          activate: options.activate !== false,
          sunsetAt: options.sunsetAt,
          tenantId: options.tenant,
          actor: {actorId: "cli"},
        })
        return {code: 0, message: `Version ${data.version} créée.`, data}
      }
      if (!options.name || !options.body) {
        throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: "name/body"})
      }
      const result = await kernel.templates.create({
        name: String(options.name),
        category: String(options.category ?? "transactional"),
        channels: (splitList(options.channels) ?? ["email"]) as ChannelType[],
        body: String(options.body),
        subject: options.subject,
        format: options.format as RenderFormat | undefined,
        locale: options.locale,
        version: options.version,
        tenantId: options.tenant,
        actor: {actorId: "cli"},
      })
      return {code: 0, message: `Template ${result.template.name} ${result.version.version} créé.`, data: result}
    } catch (error) {
      return failure(error)
    }
  }

  async preferences(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const action = String(options.action ?? "list")
      if (action === "unsubscribe") {
        if (!options.user || !options.category) {
          throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "user/category"})
        }
        const data = await kernel.preferences.unsubscribe({
          userId: String(options.user),
          category: String(options.category),
          tenantId: options.tenant,
          actor: {actorId: "cli"},
        })
        return {code: 0, data}
      }
      if (action === "set") {
        if (!options.user || !options.channel || !options.category) {
          throw new NotifyError(NOTIFY_ERRORS.PREFERENCE_INVALID, {field: "user/channel/category"})
        }
        const data = await kernel.preferences.set({
          userId: String(options.user),
          channel: String(options.channel) as ChannelType,
          category: String(options.category),
          enabled: options.disable ? false : (options.enabled !== false && options.enabled !== "false"),
          locale: options.locale,
          tenantId: options.tenant,
          actor: {actorId: "cli"},
        })
        return {code: 0, data}
      }
      const data = await kernel.preferences.list({
        userId: options.user,
        channel: options.channel as ChannelType | undefined,
        category: options.category,
        tenantId: options.tenant,
      })
      return {code: 0, data}
    } catch (error) {
      return failure(error)
    }
  }

  async inbox(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const action = String(options.action ?? "list")
      if (action === "read" || action === "archive") {
        if (!options.id || !options.user) {
          throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_NOT_FOUND, {field: "id/user"})
        }
        const data = action === "read"
          ? await kernel.inbox.markRead({notificationId: String(options.id), userId: String(options.user), tenantId: options.tenant})
          : await kernel.inbox.archive({notificationId: String(options.id), userId: String(options.user), tenantId: options.tenant})
        return {code: 0, data}
      }
      if (!options.user) throw new NotifyError(NOTIFY_ERRORS.NOTIFICATION_NOT_FOUND, {field: "user"})
      const data = await kernel.inbox.list({
        userId: String(options.user),
        tenantId: options.tenant,
        unreadOnly: Boolean(options.unread),
        archived: Boolean(options.archived),
      })
      return {code: 0, data}
    } catch (error) {
      return failure(error)
    }
  }

  async digest(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const action = String(options.action ?? "list")
      if (action === "run") {
        if (!options.id) throw new NotifyError(NOTIFY_ERRORS.DIGEST_NOT_FOUND, {field: "id"})
        const data = await kernel.digests.run(String(options.id), options.tenant)
        return {code: 0, data}
      }
      if (action === "create") {
        if (!options.user || !options.category) throw new NotifyError(NOTIFY_ERRORS.DIGEST_INVALID, {field: "user/category"})
        const data = await kernel.digests.create({
          userId: String(options.user),
          category: String(options.category),
          windowStart: options.windowStart,
          windowEnd: options.windowEnd,
          tenantId: options.tenant,
          actor: {actorId: "cli"},
        })
        return {code: 0, data}
      }
      return {
        code: 0,
        data: await kernel.digests.list({userId: options.user, tenantId: options.tenant}),
      }
    } catch (error) {
      return failure(error)
    }
  }

  async inbound(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      if (String(options.action ?? "list") === "list") {
        return {
          code: 0,
          data: await kernel.inbound.list({tenantId: options.tenant, source: options.source}),
        }
      }
      if (!options.raw && !options.payload) {
        throw new NotifyError(NOTIFY_ERRORS.INBOUND_INVALID, {field: "payload"})
      }
      const raw = options.raw ? String(options.raw) : String(options.payload)
      const payload = parseJson(options.payload) ?? JSON.parse(raw)
      const timestamp = options.timestamp ? String(options.timestamp) : String(Date.now())
      const signature = options.signature ? String(options.signature) : kernel.inbound.computeSignature(timestamp, raw)
      const result = await kernel.inbound.receive({
        source: String(options.source ?? "cli"),
        payload,
        raw,
        signature,
        timestamp,
        eventId: options.eventId,
        tenantId: options.tenant,
      })
      return {code: 0, message: `Webhook ${result.action}.`, data: result}
    } catch (error) {
      return failure(error)
    }
  }

  async privacy(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const action = String(options.action ?? "export")
      if (action === "export") {
        if (!options.user) throw new NotifyError(NOTIFY_ERRORS.PERMISSION_DENIED, {field: "user"})
        const data = await kernel.privacy.exportUser(String(options.user), options.tenant)
        return {code: 0, data}
      }
      if (action === "erase") {
        if (!options.user) throw new NotifyError(NOTIFY_ERRORS.PERMISSION_DENIED, {field: "user"})
        if (!options.yes && !options.confirm) {
          throw new NotifyError(NOTIFY_ERRORS.PERMISSION_DENIED, {
            field: "confirmation",
            hint: "Confirmez l'effacement avec --yes.",
          })
        }
        const data = await kernel.privacy.eraseUser(String(options.user), options.tenant)
        return {code: 0, message: `Données de ${options.user} effacées.`, data}
      }
      if (action === "retention") {
        const data = await kernel.privacy.runRetention({tenantId: options.tenant, at: options.at})
        return {code: 0, data}
      }
      throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field: "action", value: action})
    } catch (error) {
      return failure(error)
    }
  }

  async generate(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const plan = planPersistence({
        orm: options.orm as Orm | undefined,
        dialect: options.dialect as Dialect | undefined,
        directory: options.out ? String(options.out) : undefined,
        tablePrefix: options.prefix ? String(options.prefix) : undefined,
      })
      if (options.dryRun) {
        return {
          code: 0,
          message: `Plan ${plan.orm}/${plan.dialect} prêt.`,
          data: {orm: plan.orm, dialect: plan.dialect, directory: plan.directory, entities: plan.entities.map(entity => entity.entity), files: Object.keys(plan.files)},
        }
      }
      const files = writePersistence(plan, this.workdir)
      return {
        code: 0,
        message: `${files.length} fichier(s) généré(s).`,
        data: {orm: plan.orm, dialect: plan.dialect, directory: plan.directory, entities: plan.entities.map(entity => entity.entity), files},
      }
    } catch (error) {
      return failure(error)
    }
  }
}
