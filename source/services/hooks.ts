import type {NotifyModuleHooks} from "../types.ts"

/** Registry of optional module hooks. Hooks never replace core logic. */
export class NotifyHookRegistry {
  private readonly hooks = new Set<NotifyModuleHooks>()

  register(hooks: NotifyModuleHooks): () => void {
    this.hooks.add(hooks)
    return () => this.hooks.delete(hooks)
  }

  list(): NotifyModuleHooks[] {
    return [...this.hooks]
  }

  async render(input: Parameters<NonNullable<NotifyModuleHooks["renderTemplate"]>>[0]) {
    for (const hook of this.hooks) {
      const rendered = await hook.renderTemplate?.(input)
      if (rendered) return rendered
    }
    return null
  }

  async deliver(input: Parameters<NonNullable<NotifyModuleHooks["deliver"]>>[0]) {
    for (const hook of this.hooks) {
      const result = await hook.deliver?.(input)
      if (result) return result
    }
    return null
  }

  async resolveLocale(input: Parameters<NonNullable<NotifyModuleHooks["resolveLocale"]>>[0]) {
    for (const hook of this.hooks) {
      const locale = await hook.resolveLocale?.(input)
      if (locale) return locale
    }
    return null
  }

  async organizationDefaults(input: Parameters<NonNullable<NotifyModuleHooks["organizationDefaults"]>>[0]) {
    for (const hook of this.hooks) {
      const defaults = await hook.organizationDefaults?.(input)
      if (defaults) return defaults
    }
    return null
  }

  async protect(input: Parameters<NonNullable<NotifyModuleHooks["protect"]>>[0]) {
    for (const hook of this.hooks) {
      if (!hook.protect) continue
      const result = await hook.protect(input)
      if (result) return result
    }
    return null
  }

  async unprotect(input: Parameters<NonNullable<NotifyModuleHooks["unprotect"]>>[0]) {
    for (const hook of this.hooks) {
      if (!hook.unprotect) continue
      const result = await hook.unprotect(input)
      if (result) return result
    }
    return null
  }

  async onRetention(input: Parameters<NonNullable<NotifyModuleHooks["onRetention"]>>[0]) {
    for (const hook of this.hooks) await hook.onRetention?.(input)
  }

  async onDsr(input: Parameters<NonNullable<NotifyModuleHooks["onDsr"]>>[0]) {
    for (const hook of this.hooks) await hook.onDsr?.(input)
  }

  async scanAttachment(input: Parameters<NonNullable<NotifyModuleHooks["scanAttachment"]>>[0]) {
    for (const hook of this.hooks) {
      if (!hook.scanAttachment) continue
      const result = await hook.scanAttachment(input)
      if (result) return result
    }
    return null
  }

  async storeAttachment(input: Parameters<NonNullable<NotifyModuleHooks["storeAttachment"]>>[0]) {
    for (const hook of this.hooks) {
      if (!hook.storeAttachment) continue
      const result = await hook.storeAttachment(input)
      if (result) return result
    }
    return null
  }

  async publishRealtime(input: Parameters<NonNullable<NotifyModuleHooks["publishRealtime"]>>[0]) {
    for (const hook of this.hooks) await hook.publishRealtime?.(input)
  }

  async observe(input: Parameters<NonNullable<NotifyModuleHooks["observe"]>>[0]) {
    for (const hook of this.hooks) await hook.observe?.(input)
  }
}
