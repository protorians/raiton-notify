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
}
