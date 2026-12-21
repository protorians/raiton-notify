import "reflect-metadata"
import fs from "node:fs"
import path from "node:path"
import {pathToFileURL} from "node:url"
import {Plugin} from "raiton/framework"
import {Application, RaitonConfig} from "raiton/core"
import type {PluginScope} from "raiton/core"
import type {NotifyAdapter, NotifyConfigInput, NotifyHealthReport} from "./types.ts"
import {MemoryNotifyAdapter} from "./adapters/memory.ts"
import {NotifyKernel, NotifyRuntime} from "./kernel.ts"
import {CONTRACT_VERSION, loadProjectConfig, resolveNotifyConfig} from "./config.ts"
import {NOTIFY_EVENTS} from "./events.ts"
import {NOTIFY_ERRORS, NotifyError} from "./errors.ts"
import {capabilitiesForPath, missingCapabilities, requirementSatisfied} from "./capabilities.ts"
import {assertSinglePackage, getMount, mountOnce} from "./instance.ts"
import {createHash} from "node:crypto"

let providedAdapter: NotifyAdapter | (() => NotifyAdapter) | null = null
let lastKernel: NotifyKernel | null = null

export function setNotifyAdapter(adapter: NotifyAdapter | (() => NotifyAdapter) | null): void {
  providedAdapter = adapter
}

export function getNotifyAdapter(): NotifyAdapter {
  if (!providedAdapter) return new MemoryNotifyAdapter()
  return typeof providedAdapter === "function" ? providedAdapter() : providedAdapter
}

export function getNotifyKernel(): NotifyKernel | null {
  return lastKernel
}

async function moduleConfig(project: Record<string, any>): Promise<NotifyConfigInput> {
  const notify = project.notify ?? {}
  const nested = notify.module ?? project.notifyModule ?? {}
  const adapter = notify.adapter
  if (adapter && typeof adapter === "object" && Array.isArray(adapter.capabilities)) {
    providedAdapter = adapter as NotifyAdapter
  }
  const fileConfig = await loadProjectConfig(process.cwd())
  return {...fileConfig, ...nested} as NotifyConfigInput
}

async function generatedAdapter(
  config: ReturnType<typeof resolveNotifyConfig>,
  project: Record<string, any>,
): Promise<NotifyAdapter | undefined> {
  if (providedAdapter) return undefined
  const orm = config.persistence.orm
  if (!orm) return undefined
  const candidates = [
    path.join("source", "notify", "persistence", String(orm), "adapter.ts"),
    path.join(config.persistence.directory, "notify", "persistence", String(orm), "adapter.ts"),
    path.join(config.persistence.directory, "adapter.ts"),
  ]
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue
    try {
      const module = await import(pathToFileURL(path.resolve(candidate)).href)
      const factoryName = Object.keys(module).find(key => /^create.*NotifyAdapter$/.test(key))
      const token = (typeof project.orm === "string" ? project.orm : project.orm?.token) ?? orm
      const provider = Application.container.get(token) as any
      const db = provider?.db ?? provider?.client ?? provider?.connection ?? provider
      if (module.default && Array.isArray(module.default.capabilities)) return module.default as NotifyAdapter
      if (factoryName && typeof module[factoryName] === "function") {
        if (!db) throw new Error(`Le provider ORM "${token}" est introuvable dans le conteneur.`)
        const adapter = module[factoryName](db)
        if (adapter && Array.isArray(adapter.capabilities)) return adapter as NotifyAdapter
      }
      throw new Error(`Le fichier ${candidate} n'expose pas de fabrique d'adaptateur.`)
    } catch (error: any) {
      throw new NotifyError(NOTIFY_ERRORS.ADAPTER_INCOMPLETE, {
        file: candidate,
        message: error?.message ?? String(error),
        hint: "Générez le kit ORM Raiton et vérifiez le token du provider.",
      })
    }
  }
  return undefined
}

function pathOf(context: any): string {
  const raw = context?.req?.url ?? context?.request?.url ?? context?.url ?? context?.path ?? ""
  try {
    return new URL(String(raw), "http://raiton.local").pathname
  } catch {
    return String(raw).split("?")[0] ?? ""
  }
}

function configKey(config: ReturnType<typeof resolveNotifyConfig>, adapter: NotifyAdapter): string {
  return createHash("sha256").update(JSON.stringify({config, adapter: adapter.name})).digest("hex").slice(0, 16)
}

/** Idempotent module plugin: configures the kernel and publishes lifecycle events. */
@Plugin({name: "raiton-notify"})
export class NotifyPlugin {
  async setup(scope: PluginScope): Promise<void> {
    assertSinglePackage()
    const project = RaitonConfig.toObject() as Record<string, any>
    const input = await moduleConfig(project)
    const config = resolveNotifyConfig(input)
    const configuredAdapter = await generatedAdapter(config, project)
    const adapter = configuredAdapter ?? getNotifyAdapter()
    const key = configKey(config, adapter)
    const mountedKernel = getMount<NotifyKernel>(`raiton-notify:kernel:${key}`)
    if (mountedKernel && mountedKernel.adapter === adapter) {
      lastKernel = mountedKernel
      NotifyRuntime.use(mountedKernel)
      return
    }
    const mounted = mountOnce(`raiton-notify:kernel:${key}`, () => new NotifyKernel(config, {
      adapter,
      migrations: project.notify?.migrations,
    }))
    const kernel = mounted.value
    await kernel.initialize()
    lastKernel = kernel
    NotifyRuntime.use(kernel)
    if (!mounted.created) return

    const hooks = mountOnce(`raiton-notify:hooks:${key}`, () => {
      scope.addHook("onStart", async () => {
        await kernel.emit("NotifyStarted", {
          capabilities: config.capabilities,
          adapter: kernel.adapter.name,
          channels: Object.entries(config.channels).filter(([, value]) => value.enabled).map(([key]) => key),
          contractVersion: CONTRACT_VERSION,
        }, {})
      })
      return true
    })
    void hooks

    if (typeof (scope as any).use === "function") {
      const middleware = mountOnce(`raiton-notify:middleware:${key}`, () => async ({context, next}: any) => {
        context.state.notifyModule = {
          name: "@raiton/notify",
          capabilities: config.capabilities,
          adapter: kernel.adapter.name,
          channels: kernel.config.defaultChannels,
        }
        const pathname = pathOf(context)
        if (pathname.startsWith("/notify")) {
          const requirement = capabilitiesForPath(pathname)
          if (!requirementSatisfied(config, requirement)) {
            const missing = missingCapabilities(config, requirement)
            const error = NOTIFY_ERRORS.CAPABILITY_DISABLED
            context.reply.status(error.status)
            return context.reply.send({
              error: true,
              code: error.code,
              status: error.status,
              statusCode: error.status,
              message: error.message,
              retryable: false,
              remediation: "Activez la capacité dans la configuration ou retirez l'appel.",
              docsUrl: error.docsUrl,
              details: {capabilities: missing, surface: "rest"},
            })
          }
        }
        return next()
      })
      ;(scope as any).use(middleware.value)
    }
  }
}

export async function notifyHealth(
  kernel: NotifyKernel | null = NotifyRuntime.current,
): Promise<NotifyHealthReport> {
  if (!kernel) {
    return {
      status: "unhealthy",
      mode: "single",
      adapter: "none",
      capabilities: [],
      contractVersion: CONTRACT_VERSION,
      migrations: {applied: 0, pending: ["kernel"]},
      counts: {channels: 0, providers: 0, templates: 0, notifications: 0, deliveries: 0, preferences: 0, digests: 0, inbound: 0},
      checks: [{
        name: "kernel",
        status: "fail",
        message: "Kernel non configuré",
        remediation: "Montez NotifyPlugin ou appelez NotifyRuntime.use(kernel).",
      }],
    }
  }
  return kernel.health()
}

export {NOTIFY_EVENTS}
