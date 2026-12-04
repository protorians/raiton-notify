import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import {
  CAPABILITIES,
  CAPABILITY_DEFINITIONS,
  DEFAULT_NOTIFY_CONFIG,
  IMPLEMENTED_CAPABILITIES,
  MemoryNotifyAdapter,
  resolveNotifyConfig,
} from "../source/index.ts"
import {NOTIFY_ERRORS, NotifyError} from "../source/errors.ts"
import {createNotifyKernel} from "../source/kernel.ts"
import {clean, makeKernel} from "./helpers.ts"

afterEach(() => {
  clean()
  delete process.env.INBOUND_WEBHOOK_SECRET
})

describe("notify foundation", () => {
  it("resolves safe defaults and every implemented capability", () => {
    const resolved = resolveNotifyConfig({})
    expect(resolved.mode).toBe("single")
    expect(resolved.capabilities).toEqual([...IMPLEMENTED_CAPABILITIES])
    expect(resolved.defaultLocale).toBe("fr")
    expect(resolved.defaultChannels).toEqual(["email", "in-app"])
    expect(resolved.templates.strict).toBe(true)
    expect(resolved.retry.attempts).toBe(3)
    expect(resolved.inbound.requireSignature).toBe(true)
    expect(resolved.channels.email.enabled).toBe(true)
    expect(DEFAULT_NOTIFY_CONFIG.persistence.dialect).toBe("postgres")
    expect(CAPABILITIES.length).toBe(9)
  })

  it("normalizes codes and aliases and pulls dependencies in", () => {
    const resolved = resolveNotifyConfig({capabilities: ["008", "inbound"]})
    expect(resolved.capabilities).toEqual([
      "foundation",
      "email",
      "sms",
      "push",
      "templates",
      "preferences",
      "digests",
      "inbound",
    ])
  })

  it("rejects unknown capabilities and invalid configuration", () => {
    expect(() => resolveNotifyConfig({capabilities: ["nope"]})).toThrow(NotifyError)
    expect(() => resolveNotifyConfig({defaultChannels: ["fax" as any]})).toThrow(NotifyError)
    expect(() => resolveNotifyConfig({retry: {attempts: 0}})).toThrow(NotifyError)
    expect(() => resolveNotifyConfig({digests: {maxItems: 0}})).toThrow(NotifyError)
    expect(() => resolveNotifyConfig({quietHours: {start: "25:00", end: "08:00", timeZone: "UTC"}})).toThrow(NotifyError)
    expect(() => resolveNotifyConfig({persistence: {dialect: "oracle" as any}})).toThrow(NotifyError)
  })

  it("refuses an incomplete adapter before the first request", async () => {
    const adapter = new MemoryNotifyAdapter()
    ;(adapter as any).capabilities = ["foundation", "email"]
    await expect(makeKernel({capabilities: [...IMPLEMENTED_CAPABILITIES]}, {adapter})).rejects.toMatchObject({
      code: NOTIFY_ERRORS.ADAPTER_INCOMPLETE.code,
    })
  })

  it("fails closed when the inbound secret is missing", async () => {
    await expect(createNotifyKernel({}, {adapter: new MemoryNotifyAdapter()})).rejects.toMatchObject({
      code: NOTIFY_ERRORS.SECRET_MISSING.code,
    })
  })

  it("initializes channels and providers and reports health", async () => {
    const {kernel} = await makeKernel()
    const health = await kernel.health()
    expect(health.status).not.toBe("unhealthy")
    expect(health.adapter).toBe("memory")
    expect(health.counts.channels).toBe(4)
    expect(health.counts.providers).toBe(4)
    expect(health.checks.every(check => check.status !== "fail")).toBe(true)
  })

  it("emits lifecycle events and exposes the runtime", async () => {
    const {kernel} = await makeKernel()
    const events: string[] = []
    kernel.on("NotifyStarted", (_name) => {
      events.push("started")
    })
    await kernel.emit("NotifyStarted", {capabilities: configCapabilities()})
    expect(events).toEqual(["started"])
  })

  it("declares routes, commands, MCP tools and events per capability", () => {
    for (const definition of CAPABILITY_DEFINITIONS) {
      expect(definition.routes.length).toBeGreaterThan(0)
      expect(definition.commands.length).toBeGreaterThan(0)
      expect(Array.isArray(definition.mcpTools)).toBe(true)
      expect(definition.events.length).toBeGreaterThan(0)
    }
    expect(CAPABILITY_DEFINITIONS.find(item => item.id === "inbound")?.mcpTools).toEqual([])
  })

  it("supports multi-tenant configuration", async () => {
    const {kernel} = await makeKernel({mode: "multi"})
    expect(kernel.config.mode).toBe("multi")
  })
})

function configCapabilities(): string[] {
  return [...IMPLEMENTED_CAPABILITIES]
}
