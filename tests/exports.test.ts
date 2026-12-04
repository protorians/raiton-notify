import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import fs from "node:fs"
import path from "node:path"
import {CommandBus, QueryBus} from "raiton/core"
import * as notify from "../source/index.ts"
import {
  CreateTemplateCommand,
  NotifyHealthQuery,
  SendNotificationCommand,
} from "../source/cqrs/contracts.ts"
import "../source/cqrs/handlers.ts"
import {clean, makeKernel} from "./helpers.ts"

afterEach(() => clean())

describe("notify public surface", () => {
  it("exports contracts, adapter, services, decorators and persistence", () => {
    expect(notify.NotifyKernel).toBeDefined()
    expect(notify.NotifyRuntime).toBeDefined()
    expect(notify.MemoryNotifyAdapter).toBeDefined()
    expect(notify.NotifyPlugin).toBeDefined()
    expect(notify.ChannelService).toBeDefined()
    expect(notify.TemplateService).toBeDefined()
    expect(notify.PreferenceService).toBeDefined()
    expect(notify.NotificationService).toBeDefined()
    expect(notify.InboxService).toBeDefined()
    expect(notify.DigestService).toBeDefined()
    expect(notify.InboundService).toBeDefined()
    expect(notify.Notifiable).toBeDefined()
    expect(notify.PreferenceScoped).toBeDefined()
    expect(notify.TemplateBound).toBeDefined()
    expect(notify.InboxScoped).toBeDefined()
    expect(notify.NOTIFY_ERRORS.INBOUND_REPLAY.code).toBe("NOTIFY_INBOUND_REPLAY")
    expect(notify.CANONICAL_ENTITIES.length).toBe(11)
    expect(Object.values(notify.NOTIFY_HTTP_CONTRACTS).every(contract => contract.scopes.length > 0)).toBe(true)
    expect(notify.NOTIFY_AGENT_TOOLS.map(tool => tool.name)).toEqual([
      "notify.send",
      "notify.templates",
      "notify.status",
      "notify.preferences",
    ])
  })

  it("collects decorator metadata without transforming values", () => {
    class Customer {
      @notify.Notifiable({category: "transactional", channels: ["email"]})
      email!: string

      @notify.PreferenceScoped({channel: "sms", category: "marketing"})
      phone!: string

      @notify.TemplateBound({template: "welcome", version: "1.0.0"})
      body!: string

      @notify.InboxScoped({category: "system"})
      banner!: string

      name!: string
    }
    expect(notify.notifiableFields(Customer).email.channels).toEqual(["email"])
    expect(notify.preferenceFields(Customer).phone.channel).toBe("sms")
    expect(notify.templateFields(Customer).body.template).toBe("welcome")
    expect(notify.inboxFields(Customer).banner.category).toBe("system")
  })

  it("runs the same handlers through the Raiton CQRS buses", async () => {
    await makeKernel()
    const template: any = await CommandBus.current.execute(CreateTemplateCommand, {
      name: "welcome",
      category: "transactional",
      channels: ["email", "in-app"],
      body: "Bonjour {{name}}",
    })
    expect(template.template.name).toBe("welcome")

    const sent: any = await CommandBus.current.execute(SendNotificationCommand, {
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
    })
    expect(sent.notification.status).not.toBe("failed")

    const health: any = await QueryBus.current.execute(NotifyHealthQuery, {})
    expect(health.status).not.toBe("unhealthy")
  })

  it("matches the versioned contract snapshot", () => {
    const snapshotPath = path.join(import.meta.dir, "__snapshots__", "contracts.snapshot.json")
    const expected = JSON.parse(fs.readFileSync(snapshotPath, "utf-8"))
    const http = Object.fromEntries(
      Object.entries(notify.NOTIFY_HTTP_CONTRACTS).map(([key, value]) => [
        key,
        {method: value.method, path: value.path},
      ]),
    )
    const cqrs = Object.values(notify)
      .filter((value: any) =>
        value
        && typeof value === "object"
        && typeof value.name === "string"
        && (value.kind === "command" || value.kind === "query"))
      .map((value: any) => ({name: value.name, kind: value.kind, version: value.version}))
      .sort((left: any, right: any) => left.name.localeCompare(right.name))
    const events = Object.values(notify.NOTIFY_EVENTS)
      .map((value: any) => ({name: value.name, version: value.version}))
      .sort((left: any, right: any) => left.name.localeCompare(right.name))
    const agents = notify.NOTIFY_AGENT_TOOLS.map(tool => ({name: tool.name, scopes: tool.scopes}))
    const studio = notify.NOTIFY_STUDIO_RESOURCES.map(resource => resource.name)
    expect({http, cqrs, events, agents, studio}).toEqual(expected)
  })
})
