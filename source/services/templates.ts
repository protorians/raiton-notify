import {randomUUID} from "node:crypto"
import type {
  ChannelType,
  NotifyAdapter,
  NotifyConfig,
  NotifyEventContext,
  RenderFormat,
  RenderOptions,
  RenderedTemplate,
  Template,
  TemplateInput,
  TemplateVersion,
  TemplateVersionInput,
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import {assertCapability} from "../capabilities.ts"
import {negotiateLocale, normalizeLocale} from "../locale.ts"
import type {NotifyAuditService} from "./audit.ts"
import type {NotifyHookRegistry} from "./hooks.ts"

export interface TemplateServiceDeps {
  audit: NotifyAuditService
  hooks: NotifyHookRegistry
  now: () => number
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
}

const CHANNELS: ChannelType[] = ["email", "sms", "push", "in-app"]
const FORMATS: RenderFormat[] = ["text", "html"]
const VARIABLE_PATTERN = /\{\{\s*([\w.-]+)\s*\}\}/g

export function extractVariables(source: string): string[] {
  const variables = new Set<string>()
  for (const match of source.matchAll(VARIABLE_PATTERN)) variables.add(match[1])
  return [...variables]
}

function nextVersion(version: string): string {
  const parts = version.split(".").map(Number)
  if (parts.length !== 3 || parts.some(part => !Number.isFinite(part))) return "1.0.0"
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`
}

export class TemplateService {
  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly deps: TemplateServiceDeps,
  ) {}

  private requireTenant(tenantId?: string): void {
    if (this.config.mode === "multi" && !tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {surface: "templates"})
    }
  }

  private async resolveTemplate(name: string, tenantId?: string): Promise<Template> {
    this.requireTenant(tenantId)
    const template = await this.adapter.findTemplate(name, tenantId)
    if (!template) throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_NOT_FOUND, {template: name})
    if (this.config.mode === "multi" && template.tenantId !== tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_NOT_FOUND, {template: name})
    }
    return template
  }

  async create(input: TemplateInput): Promise<{template: Template; version: TemplateVersion}> {
    assertCapability(this.config, "templates", {surface: "service", operation: "template.create"})
    this.requireTenant(input.tenantId)
    const name = String(input.name ?? "").trim()
    if (!name) throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: "name"})
    const channels = [...new Set(input.channels ?? [])]
    if (channels.length === 0 || channels.some(channel => !CHANNELS.includes(channel))) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: "channels", value: input.channels})
    }
    const format = (input.format ?? "text") as RenderFormat
    if (!FORMATS.includes(format)) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: "format", value: format})
    }
    if (!input.body?.trim()) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: "body"})
    }
    if (await this.adapter.findTemplate(name, input.tenantId)) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_CONFLICT, {name, tenantId: input.tenantId})
    }
    const now = new Date(this.deps.now()).toISOString()
    const version = input.version ?? "1.0.0"
    if (!/^\d+\.\d+\.\d+$/.test(version)) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: "version", value: version})
    }
    const locale = input.locale === undefined ? undefined : normalizeLocale(input.locale)
    const template: Template = {
      id: randomUUID(),
      tenantId: input.tenantId,
      name,
      category: String(input.category ?? "transactional"),
      channels,
      variables: extractVariables(`${input.subject ?? ""} ${input.body}`),
      currentVersion: version,
      createdAt: now,
      updatedAt: now,
    }
    const templateVersion: TemplateVersion = {
      id: randomUUID(),
      templateId: template.id,
      tenantId: input.tenantId,
      version,
      subject: input.subject,
      body: input.body,
      format,
      locale,
      status: "active",
      variables: [...new Set([...extractVariables(`${input.subject ?? ""} ${input.body}`), ...(input.variables ?? [])])],
      activatedAt: now,
      createdAt: now,
      updatedAt: now,
    }
    await this.adapter.saveTemplate(template)
    await this.adapter.saveTemplateVersion(templateVersion)
    await this.deps.audit.record({
      action: "template.create",
      resource: "template",
      resourceId: template.id,
      context: {tenantId: input.tenantId, actorId: input.actor?.actorId, correlationId: input.actor?.correlationId},
      detail: {name, version, channels},
    })
    await this.deps.emit("NotifyTemplateCreated", {
      templateId: template.id,
      name,
      category: template.category,
      channels,
      version,
    }, {tenantId: input.tenantId, actorId: input.actor?.actorId, correlationId: input.actor?.correlationId})
    return {template, version: templateVersion}
  }

  async addVersion(input: TemplateVersionInput): Promise<TemplateVersion> {
    assertCapability(this.config, "templates", {surface: "service", operation: "template.version"})
    const template = await this.resolveTemplate(input.template, input.tenantId)
    const version = input.version ?? nextVersion(template.currentVersion)
    if (!/^\d+\.\d+\.\d+$/.test(version)) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: "version", value: version})
    }
    if (await this.adapter.findTemplateVersion(template.id, version)) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_CONFLICT, {template: template.name, version})
    }
    const format = (input.format ?? "text") as RenderFormat
    if (!FORMATS.includes(format) || !input.body?.trim()) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: FORMATS.includes(format) ? "body" : "format"})
    }
    const now = new Date(this.deps.now()).toISOString()
    const entry: TemplateVersion = {
      id: randomUUID(),
      templateId: template.id,
      tenantId: input.tenantId,
      version,
      subject: input.subject,
      body: input.body,
      format,
      locale: input.locale === undefined ? undefined : normalizeLocale(input.locale),
      status: input.activate === false ? "draft" : "active",
      variables: [...new Set([...extractVariables(`${input.subject ?? ""} ${input.body}`), ...(input.variables ?? [])])],
      sunsetAt: input.sunsetAt,
      activatedAt: input.activate === false ? undefined : now,
      createdAt: now,
      updatedAt: now,
    }
    await this.adapter.saveTemplateVersion(entry)
    if (input.activate !== false) {
      const previous = await this.adapter.findTemplateVersion(template.id, template.currentVersion)
      if (previous && previous.id !== entry.id) {
        await this.adapter.saveTemplateVersion({
          ...previous,
          status: "deprecated",
          deprecatedAt: previous.deprecatedAt ?? now,
          sunsetAt: input.sunsetAt ?? previous.sunsetAt,
          updatedAt: now,
        })
        await this.deps.emit("NotifyTemplateDeprecated", {
          templateId: template.id,
          name: template.name,
          version: previous.version,
          sunsetAt: input.sunsetAt,
        }, {tenantId: input.tenantId, actorId: input.actor?.actorId})
      }
      await this.adapter.saveTemplate({
        ...template,
        currentVersion: version,
        variables: [...new Set([...template.variables, ...entry.variables])],
        updatedAt: now,
      })
      await this.deps.emit("NotifyTemplateVersionActivated", {
        templateId: template.id,
        name: template.name,
        version,
        locale: input.locale,
      }, {tenantId: input.tenantId, actorId: input.actor?.actorId})
    }
    await this.deps.audit.record({
      action: "template.version",
      resource: "template",
      resourceId: template.id,
      context: {tenantId: input.tenantId, actorId: input.actor?.actorId},
      detail: {name: template.name, version, status: entry.status},
    })
    return entry
  }

  async deprecate(input: {
    template: string
    version: string
    sunsetAt?: string
    tenantId?: string
    actor?: {actorId?: string; correlationId?: string}
  }): Promise<TemplateVersion> {
    assertCapability(this.config, "templates", {surface: "service", operation: "template.deprecate"})
    const template = await this.resolveTemplate(input.template, input.tenantId)
    const version = await this.adapter.findTemplateVersion(template.id, input.version)
    if (!version) throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_VERSION_NOT_FOUND, {template: input.template, version: input.version})
    if (input.sunsetAt !== undefined && !Number.isFinite(Date.parse(input.sunsetAt))) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {field: "sunsetAt", value: input.sunsetAt})
    }
    const now = new Date(this.deps.now()).toISOString()
    const updated = {...version, status: "deprecated" as const, deprecatedAt: now, sunsetAt: input.sunsetAt ?? version.sunsetAt, updatedAt: now}
    await this.adapter.saveTemplateVersion(updated)
    await this.deps.audit.record({
      action: "template.deprecate",
      resource: "template",
      resourceId: template.id,
      context: {tenantId: input.tenantId, actorId: input.actor?.actorId, correlationId: input.actor?.correlationId},
      detail: {name: template.name, version: version.version, sunsetAt: updated.sunsetAt},
    })
    await this.deps.emit("NotifyTemplateDeprecated", {
      templateId: template.id,
      name: template.name,
      version: version.version,
      sunsetAt: updated.sunsetAt,
    }, {tenantId: input.tenantId, actorId: input.actor?.actorId})
    return updated
  }

  async list(filter: Parameters<NotifyAdapter["listTemplates"]>[0] = {}): Promise<Template[]> {
    assertCapability(this.config, "templates", {surface: "service", operation: "templates.list"})
    this.requireTenant(filter.tenantId)
    return this.adapter.listTemplates(filter)
  }

  async listVersions(templateId?: string, tenantId?: string): Promise<TemplateVersion[]> {
    assertCapability(this.config, "templates", {surface: "service", operation: "templates.versions"})
    this.requireTenant(tenantId)
    const versions = await this.adapter.listTemplateVersions(templateId)
    if (tenantId === undefined) return versions
    return versions.filter(version => version.tenantId === tenantId || version.tenantId === undefined && this.config.mode !== "multi")
  }

  async render(name: string, options: RenderOptions = {}, tenantId?: string): Promise<RenderedTemplate> {
    assertCapability(this.config, "templates", {surface: "service", operation: "templates.render"})
    const template = await this.resolveTemplate(name, tenantId)
    const versions = (await this.adapter.listTemplateVersions(template.id))
      .filter(item => item.status !== "archived" && (this.config.mode !== "multi" || item.tenantId === tenantId))
    const version = await this.selectVersion(template, versions, options)
    if (!version) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_VERSION_NOT_FOUND, {template: name, version: template.currentVersion})
    }
    const strict = options.strict ?? this.config.templates.strict
    const locale = version.locale
      ? normalizeLocale(version.locale)
      : normalizeLocale(negotiateLocale(options.locale, [], this.config.defaultLocale))
    let subject = version.subject
    let body = version.body
    const variables = options.variables ?? {}
    const missing: string[] = []

    const hooked = await this.deps.hooks.render({
      template: template.name,
      version: version.version,
      locale,
      variables,
    })
    if (hooked) {
      subject = hooked.subject
      body = hooked.body
    } else {
      const substitute = (source: string): string =>
        source.replace(VARIABLE_PATTERN, (_match, variable: string) => {
          if (!(variable in variables)) {
            missing.push(variable)
            return `{{${variable}}}`
          }
          const value = variables[variable]
          return value === null || value === undefined ? "" : String(value)
        })
      subject = version.subject === undefined ? undefined : substitute(version.subject)
      body = substitute(version.body)
    }
    if (missing.length > 0 && strict) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_INVALID, {
        template: name,
        version: version.version,
        variables: [...new Set(missing)],
      })
    }
    const deprecated = version.status === "deprecated"
    if (deprecated && !this.config.templates.allowDeprecated) {
      throw new NotifyError(NOTIFY_ERRORS.TEMPLATE_DEPRECATED, {
        template: name,
        version: version.version,
        sunsetAt: version.sunsetAt,
        hint: "Migrez vers la version courante ou activez templates.allowDeprecated.",
      })
    }
    return {
      template: template.name,
      version: version.version,
      subject,
      body,
      locale,
      missing: [...new Set(missing)],
      deprecated,
      sunsetAt: version.sunsetAt,
    }
  }

  async preview(name: string, options: RenderOptions = {}, tenantId?: string): Promise<RenderedTemplate> {
    return this.render(name, {...options, strict: false}, tenantId)
  }

  async test(name: string, options: RenderOptions = {}, tenantId?: string): Promise<{rendered: RenderedTemplate; channels: ChannelType[]}> {
    const template = await this.resolveTemplate(name, tenantId)
    return {rendered: await this.render(name, options, tenantId), channels: template.channels}
  }

  private async selectVersion(
    template: Template,
    versions: TemplateVersion[],
    options: RenderOptions,
  ): Promise<TemplateVersion | undefined> {
    if (options.version) return versions.find(item => item.version === options.version)
    const available = [...new Set(versions.map(item => item.locale).filter((locale): locale is string => Boolean(locale)))]
    const fallback = this.config.defaultLocale
    const hooked = await this.deps.hooks.resolveLocale({
      requested: options.locale ?? fallback,
      available,
      fallback,
    })
    const negotiated = hooked ?? negotiateLocale(options.locale ?? fallback, available, fallback)
    const localized = versions.find(item =>
      item.locale && normalizeLocale(item.locale).toLowerCase() === normalizeLocale(negotiated).toLowerCase(),
    )
    return localized ?? versions.find(item => item.version === template.currentVersion) ?? versions[0]
  }
}
