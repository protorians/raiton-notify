import "reflect-metadata"
import {MemoryNotifyAdapter} from "../source/adapters/memory.ts"
import {NotifyKernel, NotifyRuntime, createNotifyKernel} from "../source/kernel.ts"
import {IMPLEMENTED_CAPABILITIES, type NotifyAdapter, type NotifyConfigInput} from "../source/types.ts"

export class TestClock {
  current: number

  constructor(start = Date.parse("2026-01-01T12:00:00.000Z")) {
    this.current = start
  }

  now = (): number => this.current

  advance(ms: number): number {
    this.current += ms
    return this.current
  }
}

export function config(input: NotifyConfigInput = {}): NotifyConfigInput {
  return {
    mode: "single",
    capabilities: [...IMPLEMENTED_CAPABILITIES],
    ...input,
  }
}

export interface KernelHarness {
  kernel: NotifyKernel
  adapter: MemoryNotifyAdapter
  clock: TestClock
}

export async function makeKernel(
  input: NotifyConfigInput = {},
  options: {
    adapter?: NotifyAdapter
    clock?: TestClock
    inboundSecret?: string
    sleep?: (ms: number) => Promise<void>
    contractVersion?: string
    migrations?: {applied?: number; pending?: string[]}
  } = {},
): Promise<KernelHarness> {
  const adapter = options.adapter instanceof MemoryNotifyAdapter ? options.adapter : new MemoryNotifyAdapter()
  const clock = options.clock ?? new TestClock()
  const kernel = await createNotifyKernel(config(input), {
    adapter: options.adapter ?? adapter,
    now: clock.now,
    inboundSecret: options.inboundSecret ?? "test-inbound-secret",
    sleep: options.sleep,
    contractVersion: options.contractVersion,
    migrations: options.migrations,
  })
  NotifyRuntime.use(kernel)
  return {kernel, adapter, clock}
}

export async function seedTemplate(kernel: NotifyKernel, tenantId?: string): Promise<void> {
  await kernel.templates.create({
    name: "welcome",
    category: "transactional",
    channels: ["email", "in-app"],
    subject: "Bienvenue {{name}}",
    body: "Bonjour {{name}}, votre compte est prêt.",
    ...(tenantId ? {tenantId} : {}),
  })
}

export function clean(): void {
  NotifyRuntime.reset()
}
