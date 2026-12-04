import fs from "node:fs"
import path from "node:path"
import {pathToFileURL} from "node:url"
import {
  CAPABILITIES,
  CAPABILITY_BY_CODE,
  CAPABILITY_BY_ID,
  CAPABILITY_DEFINITIONS,
  IMPLEMENTED_CAPABILITIES,
  type CapabilityId,
  type CapabilityInput,
  type ChannelType,
  type NotifyConfig,
  type NotifyConfigInput,
  type NotifyMode,
} from "./types.ts"
import {NOTIFY_ERRORS, NotifyError} from "./errors.ts"

export const CONTRACT_VERSION = "1.0.0"
export const RAITON_SUPPORTED_RANGE = ">=6.20.1-beta.42 <7.0.0"
export const CONFIG_VERSION = 1
export const CONFIG_FILE = "raiton-notify.config.json"

export const PRESETS = ["local", "team", "regulated"] as const
export type Preset = (typeof PRESETS)[number]

const MODES: NotifyMode[] = ["single", "multi"]
const CHANNELS: ChannelType[] = ["email", "sms", "push", "in-app"]
const DIALECTS = ["postgres", "mysql", "sqlite"]
const LOCALE_PATTERN = /^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-[A-Z]{2}|-\d{3})?$/

export const DEFAULT_NOTIFY_CONFIG: NotifyConfig = {
  mode: "single",
  capabilities: [...IMPLEMENTED_CAPABILITIES],
  defaultLocale: "fr",
  defaultChannels: ["email", "in-app"],
  channels: {
    email: {enabled: true, provider: "memory-email", fallback: ["in-app"]},
    sms: {enabled: true, provider: "memory-sms", fallback: ["in-app"]},
    push: {enabled: true, provider: "memory-push", fallback: ["in-app"]},
    "in-app": {enabled: true, provider: "memory-in-app", fallback: []},
  },
  templates: {
    strict: true,
    allowDeprecated: true,
  },
  retry: {
    attempts: 3,
    backoffMs: 1_000,
  },
  quietHours: {
    start: "22:00",
    end: "08:00",
    timeZone: "UTC",
  },
  digests: {
    windowMinutes: 1_440,
    maxItems: 50,
  },
  inbound: {
    secretEnv: "INBOUND_WEBHOOK_SECRET",
    toleranceSeconds: 300,
    antiReplayTtlSeconds: 86_400,
    requireSignature: true,
  },
  providers: {
    email: {provider: "memory-email"},
    sms: {provider: "memory-sms"},
    push: {provider: "memory-push"},
    "in-app": {provider: "memory-in-app"},
  },
  persistence: {
    orm: null,
    dialect: "postgres",
    directory: "source/database",
  },
}

const PRESET_VALUES: Record<Preset, NotifyConfigInput> = {
  local: {},
  team: {
    mode: "multi",
    defaultChannels: ["email", "in-app"],
    templates: {strict: true, allowDeprecated: true},
    retry: {attempts: 3, backoffMs: 2_000},
  },
  regulated: {
    mode: "multi",
    defaultChannels: ["email", "in-app"],
    templates: {strict: true, allowDeprecated: false},
    retry: {attempts: 5, backoffMs: 5_000},
    quietHours: {start: "21:00", end: "09:00", timeZone: "Europe/Paris"},
    inbound: {requireSignature: true, toleranceSeconds: 120, antiReplayTtlSeconds: 172_800},
  },
}

export function presetConfig(preset: Preset): NotifyConfigInput {
  return JSON.parse(JSON.stringify(PRESET_VALUES[preset])) as NotifyConfigInput
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function mergeDefined<T extends Record<string, any>>(base: T, patch?: Record<string, any>): T {
  const result: Record<string, any> = {...base}
  if (!patch) return result as T
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (isPlainObject(value) && isPlainObject(base[key])) {
      result[key] = mergeDefined(base[key], value)
    } else {
      result[key] = value
    }
  }
  return result as T
}

function assertRange(value: number, field: string, min: number, max: number): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field, value, min, max})
  }
}

function assertChannel(value: unknown, field: string): ChannelType {
  const channel = String(value ?? "") as ChannelType
  if (!CHANNELS.includes(channel)) {
    throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field, value, allowed: CHANNELS})
  }
  return channel
}

function assertChannels(value: unknown, field: string): ChannelType[] {
  if (!Array.isArray(value)) {
    throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field, value})
  }
  return [...new Set(value.map(item => assertChannel(item, field)))]
}

function assertQuietHours(value: {start: string; end: string; timeZone: string}, field: string): void {
  for (const key of ["start", "end"] as const) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value[key])) {
      throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field: `${field}.${key}`, value: value[key]})
    }
  }
  if (!value.timeZone.trim()) {
    throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field: `${field}.timeZone`})
  }
}

export function normalizeCapability(input: CapabilityInput): CapabilityId {
  const raw = String(input ?? "").trim().toLowerCase()
  if (!raw) throw new NotifyError(NOTIFY_ERRORS.CAPABILITY_UNKNOWN, {capability: input})
  if ((CAPABILITIES as readonly string[]).includes(raw)) return raw as CapabilityId
  const byCode = CAPABILITY_BY_CODE[raw]
  if (byCode) return byCode.id
  const byAlias = CAPABILITY_DEFINITIONS.find(definition =>
    definition.aliases.some(alias => alias.toLowerCase() === raw),
  )
  if (byAlias) return byAlias.id
  throw new NotifyError(NOTIFY_ERRORS.CAPABILITY_UNKNOWN, {capability: input, available: CAPABILITIES})
}

export function resolveCapabilities(input: CapabilityInput[] = [...IMPLEMENTED_CAPABILITIES]): CapabilityId[] {
  const selected = new Set<CapabilityId>()
  const visit = (capability: CapabilityId): void => {
    if (selected.has(capability)) return
    selected.add(capability)
    for (const dependency of CAPABILITY_BY_ID[capability].requires) visit(dependency)
  }
  for (const value of input) visit(normalizeCapability(value))
  return CAPABILITIES.filter(capability => selected.has(capability))
}

export interface CapabilityValidationOptions {
  allowUnimplemented?: boolean
}

export function validateCapabilityComposition(
  config: NotifyConfig,
  options: CapabilityValidationOptions = {},
): void {
  for (const capability of config.capabilities) {
    const definition = CAPABILITY_BY_ID[capability]
    if (!definition) throw new NotifyError(NOTIFY_ERRORS.CAPABILITY_UNKNOWN, {capability})
    for (const dependency of definition.requires) {
      if (!config.capabilities.includes(dependency)) {
        throw new NotifyError(NOTIFY_ERRORS.CAPABILITY_DEPENDENCY, {capability, missing: dependency})
      }
    }
    if (!options.allowUnimplemented && !IMPLEMENTED_CAPABILITIES.includes(capability)) {
      throw new NotifyError(NOTIFY_ERRORS.CAPABILITY_NOT_IMPLEMENTED, {
        capability,
        implemented: IMPLEMENTED_CAPABILITIES,
        hint: "Activez uniquement les capacités implémentées ou attendez la spec correspondante.",
      })
    }
  }
}

export function resolveNotifyConfig(
  input: NotifyConfigInput = {},
  options: CapabilityValidationOptions = {},
): NotifyConfig {
  const mode = input.mode ?? DEFAULT_NOTIFY_CONFIG.mode
  if (!MODES.includes(mode)) {
    throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field: "mode", value: mode, allowed: MODES})
  }
  const config = mergeDefined(DEFAULT_NOTIFY_CONFIG as any, input as any) as NotifyConfig
  config.mode = mode
  config.capabilities = resolveCapabilities(input.capabilities ?? DEFAULT_NOTIFY_CONFIG.capabilities)
  config.defaultLocale = String(config.defaultLocale)
  if (!LOCALE_PATTERN.test(config.defaultLocale)) {
    throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field: "defaultLocale", value: config.defaultLocale})
  }
  config.defaultChannels = assertChannels(config.defaultChannels, "defaultChannels")
  for (const channel of CHANNELS) {
    const value = config.channels[channel]
    value.enabled = Boolean(value.enabled)
    value.provider = String(value.provider ?? `memory-${channel}`)
    value.fallback = assertChannels(value.fallback ?? [], `channels.${channel}.fallback`)
    config.providers[channel] = {provider: String(config.providers[channel]?.provider ?? value.provider)}
  }
  assertRange(config.retry.attempts, "retry.attempts", 1, 10)
  assertRange(config.retry.backoffMs, "retry.backoffMs", 0, 300_000)
  assertQuietHours(config.quietHours, "quietHours")
  assertRange(config.digests.windowMinutes, "digests.windowMinutes", 1, 10_080)
  assertRange(config.digests.maxItems, "digests.maxItems", 1, 1_000)
  assertRange(config.inbound.toleranceSeconds, "inbound.toleranceSeconds", 0, 3_600)
  assertRange(config.inbound.antiReplayTtlSeconds, "inbound.antiReplayTtlSeconds", 60, 2_592_000)
  if (!config.inbound.secretEnv.trim()) {
    throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {field: "inbound.secretEnv"})
  }
  if (!DIALECTS.includes(config.persistence.dialect)) {
    throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {
      field: "persistence.dialect",
      value: config.persistence.dialect,
      allowed: DIALECTS,
    })
  }
  validateCapabilityComposition(config, options)
  return config
}

export function configPath(workdir: string): string | null {
  for (const candidate of [CONFIG_FILE, "raiton.notify.json"]) {
    const target = path.join(workdir, candidate)
    if (fs.existsSync(target)) return target
  }
  return null
}

export async function loadProjectConfig(workdir: string): Promise<NotifyConfigInput> {
  const file = configPath(workdir)
  if (file) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"))
      if (!isPlainObject(parsed)) throw new Error("La configuration doit être un objet JSON.")
      if (parsed.configVersion !== undefined && parsed.configVersion !== CONFIG_VERSION) {
        throw new NotifyError(NOTIFY_ERRORS.CONTRACT_INCOMPATIBLE, {
          file: path.relative(workdir, file),
          configVersion: parsed.configVersion,
          supported: CONFIG_VERSION,
        })
      }
      return parsed as NotifyConfigInput
    } catch (error: any) {
      if (error instanceof NotifyError) throw error
      throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {
        file: path.relative(workdir, file),
        message: error?.message ?? String(error),
      })
    }
  }
  for (const candidate of ["raiton.config.ts", "raiton.config.js", "raiton.config.mjs"]) {
    const target = path.join(workdir, candidate)
    if (!fs.existsSync(target)) continue
    try {
      const module = await import(pathToFileURL(target).href)
      const value = module.default ?? module.config ?? {}
      const notify = value.notify ?? value.module ?? {}
      return isPlainObject(notify) ? notify : {}
    } catch (error: any) {
      throw new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {
        file: candidate,
        message: error?.message ?? String(error),
      })
    }
  }
  return {}
}

export async function loadResolvedConfig(workdir: string): Promise<NotifyConfig> {
  return resolveNotifyConfig(await loadProjectConfig(workdir))
}

export function writeProjectConfig(workdir: string, config: NotifyConfigInput): string {
  const target = path.join(workdir, CONFIG_FILE)
  const payload = {configVersion: CONFIG_VERSION, ...config}
  fs.writeFileSync(target, `${JSON.stringify(payload, null, 2)}\n`, "utf-8")
  return target
}

export function capabilitySummary(
  config: NotifyConfig,
): Array<{id: CapabilityId; enabled: boolean; implemented: boolean}> {
  return CAPABILITIES.map(id => ({
    id,
    enabled: config.capabilities.includes(id),
    implemented: IMPLEMENTED_CAPABILITIES.includes(id),
  }))
}
