import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {NotifyCliService} from "../source/cli/service.ts"
import {CONFIG_FILE} from "../source/config.ts"
import {clean} from "./helpers.ts"

const directories: string[] = []

function workdir(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-notify-cli-"))
  directories.push(directory)
  return directory
}

afterEach(() => {
  clean()
  delete process.env.INBOUND_WEBHOOK_SECRET
  for (const directory of directories.splice(0)) {
    fs.rmSync(directory, {recursive: true, force: true})
  }
})

describe("notify CLI", () => {
  it("initializes a versioned configuration and the persistence plan", async () => {
    const directory = workdir()
    const service = new NotifyCliService(directory)

    const dryRun = await service.init({dryRun: true})
    expect(dryRun.code).toBe(0)
    expect(fs.existsSync(path.join(directory, CONFIG_FILE))).toBe(false)

    const result = await service.init({preset: "local", orm: "generic", dialect: "postgres"})
    expect(result.code).toBe(0)
    expect(fs.existsSync(path.join(directory, CONFIG_FILE))).toBe(true)

    const config = JSON.parse(fs.readFileSync(path.join(directory, CONFIG_FILE), "utf-8"))
    expect(config.configVersion).toBe(1)
    expect(config.capabilities).toContain("inbound")
    expect(fs.existsSync(path.join(directory, "source/database/schema.sql"))).toBe(true)
    expect(fs.existsSync(path.join(directory, "source/database/adapter.ts"))).toBe(true)

    const schema = fs.readFileSync(path.join(directory, "source/database/schema.sql"), "utf-8")
    expect(schema).toContain("notify_notifications")
    expect(schema).toContain("notify_preferences")
    expect(schema).toContain("notify_inbound")
  })

  it("refuses to overwrite without --force", async () => {
    const directory = workdir()
    const service = new NotifyCliService(directory)
    expect((await service.init({})).code).toBe(0)
    const second = await service.init({})
    expect(second.code).toBe(2)
    expect(second.message).toContain("NOTIFY_CONFIG_INVALID")
  })

  it("runs doctor, capabilities, template, send and generate", async () => {
    process.env.INBOUND_WEBHOOK_SECRET = "test-secret"
    const directory = workdir()
    const service = new NotifyCliService(directory)
    await service.init({})

    const doctor = await service.doctor({json: true})
    expect(doctor.code).toBe(0)
    expect((doctor.data as any).status).not.toBe("unhealthy")

    const capabilities = await service.capabilities({json: true})
    expect(capabilities.code).toBe(0)
    expect((capabilities.data as any[]).length).toBe(9)
    expect((capabilities.data as any[]).find(item => item.id === "inbound").enabled).toBe(true)

    const created = await service.template({
      action: "create",
      name: "welcome",
      category: "transactional",
      channels: "email,in-app",
      subject: "Bienvenue {{name}}",
      body: "Bonjour {{name}}",
    })
    expect(created.code).toBe(0)

    const listed = await service.template({action: "list"})
    expect((listed.data as any[]).length).toBe(1)

    const preview = await service.template({
      action: "preview",
      name: "welcome",
      data: JSON.stringify({name: "Ada"}),
    })
    expect((preview.data as any).body).toBe("Bonjour Ada")

    const sent = await service.send({
      user: "user-1",
      to: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: JSON.stringify({name: "Ada"}),
    })
    expect(sent.code).toBe(0)
    expect((sent.data as any).notification.status).not.toBe("failed")

    await service.preferences({action: "set", user: "user-1", channel: "email", category: "marketing", disable: true})
    const preferences = await service.preferences({action: "list", user: "user-1"})
    expect((preferences.data as any[]).length).toBe(1)
    expect((preferences.data as any[])[0].enabled).toBe(false)

    const generated = await service.generate({orm: "prisma", dialect: "sqlite", dryRun: true})
    expect(generated.code).toBe(0)
    expect((generated.data as any).entities).toContain("InboundMessage")
  })

  it("receives a signed inbound webhook and lists it", async () => {
    process.env.INBOUND_WEBHOOK_SECRET = "test-secret"
    const directory = workdir()
    const service = new NotifyCliService(directory)
    await service.init({})

    const payload = JSON.stringify({eventId: "evt-cli", type: "reply", userId: "user-1"})
    const received = await service.inbound({
      action: "receive",
      source: "provider",
      payload,
      eventId: "evt-cli",
    })
    expect(received.code).toBe(0)
    const listed = await service.inbound({action: "list", source: "provider"})
    expect((listed.data as any[]).length).toBe(1)
  })

  it("requires confirmation for destructive commands and exposes privacy operations", async () => {
    process.env.INBOUND_WEBHOOK_SECRET = "test-secret"
    const directory = workdir()
    const service = new NotifyCliService(directory)
    await service.init({})

    const forced = await service.init({force: true})
    expect(forced.code).toBe(2)
    expect(forced.message).toContain("NOTIFY_CONFIG_INVALID")
    const confirmed = await service.init({force: true, yes: true})
    expect(confirmed.code).toBe(0)

    await service.template({
      action: "create",
      name: "welcome",
      category: "transactional",
      channels: "email",
      body: "Bonjour {{name}}",
    })
    await service.send({
      user: "user-1",
      to: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: JSON.stringify({name: "Ada"}),
      channels: "email",
    })
    const exported = await service.privacy({action: "export", user: "user-1"})
    expect(exported.code).toBe(0)
    expect((exported.data as any).notifications.length).toBe(1)

    const refused = await service.privacy({action: "erase", user: "user-1"})
    expect(refused.code).toBe(1)
    expect(refused.message).toContain("NOTIFY_PERMISSION_DENIED")

    const erased = await service.privacy({action: "erase", user: "user-1", yes: true})
    expect(erased.code).toBe(0)
    expect((erased.data as any).counts.notifications).toBe(1)
    const after = await service.privacy({action: "export", user: "user-1"})
    expect((after.data as any).notifications.length).toBe(0)
  })

  it("reports pending persistence migrations in doctor without applying them", async () => {
    process.env.INBOUND_WEBHOOK_SECRET = "test-secret"
    const directory = workdir()
    const service = new NotifyCliService(directory)
    await service.init({orm: "generic"})
    fs.rmSync(path.join(directory, "source/database/schema.sql"))
    service.reset()
    const doctor = await service.doctor({json: true})
    expect(doctor.code).toBe(2)
    expect((doctor.data as any).status).toBe("unhealthy")
    expect((doctor.data as any).migrations.pending.some((item: string) => item.includes("schema.sql"))).toBe(true)
    expect(fs.existsSync(path.join(directory, "source/database/schema.sql"))).toBe(false)
  })
})
