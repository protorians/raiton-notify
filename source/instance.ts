import path from "node:path"
import {fileURLToPath} from "node:url"
import {NOTIFY_ERRORS, NotifyError} from "./errors.ts"

interface ModuleRegistry {
  roots: Set<string>
  mounts: Map<string, unknown>
  version: number
}

const KEY = Symbol.for("raiton.notify.module-registry")

function registry(): ModuleRegistry {
  const global = globalThis as Record<symbol, ModuleRegistry | undefined>
  if (!global[KEY]) {
    global[KEY] = {roots: new Set(), mounts: new Map(), version: 1}
  }
  return global[KEY]!
}

export function packageRoot(): string {
  return path.resolve(fileURLToPath(new URL("../", import.meta.url)))
}

/** Records the physical package root so duplicate copies fail closed. */
export function registerPackage(root = packageRoot()): string[] {
  const state = registry()
  state.roots.add(root)
  return [...state.roots]
}

export function packageRoots(): string[] {
  return [...registry().roots]
}

export function duplicateRoots(roots: Iterable<string>): string[] {
  const unique = [...new Set(roots)]
  return unique.length > 1 ? unique : []
}

export function duplicatePackages(): string[] {
  return duplicateRoots(packageRoots())
}

export function assertSinglePackage(): void {
  const duplicates = duplicatePackages()
  if (duplicates.length > 1) {
    throw new NotifyError(NOTIFY_ERRORS.DUPLICATE_PACKAGE, {
      packages: duplicates,
      hint: "Dédupliquez @raiton/notify dans le graphe de dépendances pour partager le runtime et les hooks.",
    })
  }
}

/** Idempotent hot-reload/mount guard shared by every physical copy. */
export function mountOnce<T>(key: string, factory: () => T): {value: T; created: boolean} {
  const state = registry()
  if (state.mounts.has(key)) return {value: state.mounts.get(key) as T, created: false}
  const value = factory()
  state.mounts.set(key, value)
  return {value, created: true}
}

export function getMount<T>(key: string): T | null {
  return (registry().mounts.get(key) as T | undefined) ?? null
}

export function clearMount(key?: string): void {
  const state = registry()
  if (key) state.mounts.delete(key)
  else state.mounts.clear()
}

export function resetInstanceRegistryForTests(): void {
  clearMount()
  registry().roots.clear()
  registerPackage()
}

registerPackage()
