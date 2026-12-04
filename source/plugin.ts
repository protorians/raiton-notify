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

/** Idempotent module plugin: configures the kernel and publishes lifecycle events. */
@Plugin({name: "raiton-notify"})
export class NotifyPlugin {
  async setup(scope: PluginScope): Promise<void> {
    const project = RaitonConfig.toObject() as Record<string, any>
    const input = await moduleConfig(project)
    const config = resolveNotifyConfig(input)
    const configuredAdapter = await generatedAdapter(config, project)
    const kernel = new NotifyKernel(config, {adapter: configuredAdapter ?? getNotifyAdapter()})
    await kernel.initialize()
    lastKernel = kernel
    NotifyRuntime.use(kernel)

    scope.addHook("onStart", async () => {
      await kernel.emit("NotifyStarted", {
        capabilities: config.capabilities,
        adapter: kernel.adapter.name,
        channels: Object.entries(config.channels).filter(([, value]) => value.enabled).map(([key]) => key),
        contractVersion: CONTRACT_VERSION,
      }, {})
    })

    if (typeof (scope as any).use === "function") {
      ;(scope as any).use(async ({context, next}: any) => {
        context.state.notifyModule = {
          name: "@raiton/notify",
          capabilities: config.capabilities,
          adapter: kernel.adapter.name,
          channels: kernel.config.defaultChannels,
        }
        return next()
      })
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
