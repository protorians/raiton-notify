import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import {NOTIFY_ERRORS} from "../source/errors.ts"
import {clean, makeKernel, seedTemplate, TestClock} from "./helpers.ts"

afterEach(() => clean())

describe("templates", () => {
  it("creates, renders and previews a versioned template", async () => {
    const {kernel} = await makeKernel()
    await seedTemplate(kernel)

    const preview = await kernel.templates.preview("welcome", {
      locale: "fr",
      variables: {name: "Ada"},
    })
    expect(preview.subject).toBe("Bienvenue Ada")
    expect(preview.body).toContain("Bonjour Ada")
    expect(preview.version).toBe("1.0.0")

    const tolerant = await kernel.templates.preview("welcome", {variables: {}})
    expect(tolerant.missing).toEqual(["name"])
    await expect(kernel.templates.render("welcome", {variables: {}})).rejects.toMatchObject({
      code: NOTIFY_ERRORS.TEMPLATE_INVALID.code,
    })
  })

  it("warns on deprecated versions and enforces strict mode when configured", async () => {
    const {kernel} = await makeKernel({templates: {strict: true, allowDeprecated: true}})
    await seedTemplate(kernel)
    await kernel.templates.addVersion({template: "welcome", body: "Salut {{name}}", version: "2.0.0"})

    const old = await kernel.templates.render("welcome", {version: "1.0.0", variables: {name: "Ada"}})
    expect(old.version).toBe("1.0.0")
    expect(old.deprecated).toBe(true)
    expect(old.body).toContain("Bonjour Ada")

    const {kernel: strictKernel} = await makeKernel({templates: {strict: true, allowDeprecated: false}})
    await seedTemplate(strictKernel)
    await strictKernel.templates.addVersion({template: "welcome", body: "Salut {{name}}", version: "2.0.0"})
    await expect(strictKernel.templates.render("welcome", {version: "1.0.0", variables: {name: "Ada"}})).rejects.toMatchObject({
      code: NOTIFY_ERRORS.TEMPLATE_DEPRECATED.code,
    })
  })
})

describe("notification delivery", () => {
  it("sends through allowed channels with preferences and records deliveries", async () => {
    const {kernel} = await makeKernel()
    await seedTemplate(kernel)
    const result = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
    })
    expect(result.notification.status).not.toBe("failed")
    expect(result.deliveries.map(delivery => delivery.channel).sort()).toEqual(["email", "in-app"])
    expect(result.deliveries.some(delivery => delivery.status === "sent")).toBe(true)
    expect(result.deliveries.some(delivery => delivery.status === "delivered")).toBe(true)
    expect(result.notification.frozenPreferences).toBeTruthy()

    const deliveries = await kernel.notifications.deliveries(result.notification.id)
    expect(deliveries.length).toBe(2)
  })

  it("respects disabled preferences and marks the notification undeliverable", async () => {
    const {kernel} = await makeKernel()
    await seedTemplate(kernel)
    for (const channel of ["email", "in-app"] as const) {
      await kernel.preferences.set({
        userId: "user-1",
        channel,
        category: "transactional",
        enabled: false,
      })
    }
    const result = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
    })
    expect(result.status).toBe("undeliverable")
    expect(result.deliveries.every(delivery => delivery.status === "skipped")).toBe(true)
  })

  it("filters out disabled capability channels", async () => {
    const {kernel} = await makeKernel({capabilities: ["foundation", "email", "in-app"]})
    await seedTemplate(kernel)
    const result = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
      channels: ["email", "sms"],
    })
    expect(result.notification.channels).toEqual(["email"])
    expect(result.deliveries.some(delivery => delivery.channel === "sms")).toBe(false)
  })

  it("applies quiet hours outside critical priority", async () => {
    const clock = new TestClock(Date.parse("2026-01-01T23:00:00.000Z"))
    const {kernel} = await makeKernel({}, {clock})
    await seedTemplate(kernel)
    const normal = await kernel.preferences.decide({
      userId: "user-1",
      channel: "email",
      category: "marketing",
      priority: "normal",
    })
    expect(normal.allowed).toBe(false)
    expect(normal.reason).toBe("quiet-hours")
    const critical = await kernel.preferences.decide({
      userId: "user-1",
      channel: "email",
      category: "marketing",
      priority: "critical",
    })
    expect(critical.allowed).toBe(true)
  })

  it("isolates tenants", async () => {
    const {kernel} = await makeKernel({mode: "multi"})
    await seedTemplate(kernel)
    const result = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
      tenantId: "alpha",
    })
    await expect(kernel.notifications.get(result.notification.id, "beta")).rejects.toMatchObject({
      code: NOTIFY_ERRORS.TENANT_FORBIDDEN.code,
    })
  })
})

describe("in-app inbox and digests", () => {
  it("lists, reads, archives and counts the inbox", async () => {
    const {kernel} = await makeKernel({capabilities: ["foundation", "in-app", "email", "templates", "preferences"]})
    await kernel.templates.create({
      name: "inbox",
      category: "transactional",
      channels: ["in-app"],
      body: "Message {{text}}",
    })
    const sent = await kernel.notifications.send({
      userId: "user-1",
      recipient: "user-1",
      category: "transactional",
      template: "inbox",
      data: {text: "un"},
      channels: ["in-app"],
    })
    const inbox = await kernel.inbox.list({userId: "user-1"})
    expect(inbox.items.length).toBe(1)
    expect(inbox.unread).toBe(1)
    expect(await kernel.inbox.badge({userId: "user-1"})).toBe(1)

    await kernel.inbox.markRead({notificationId: sent.notification.id, userId: "user-1"})
    expect(await kernel.inbox.badge({userId: "user-1"})).toBe(0)
    await kernel.inbox.archive({notificationId: sent.notification.id, userId: "user-1"})
    expect((await kernel.inbox.list({userId: "user-1"})).items.length).toBe(0)
    expect((await kernel.inbox.list({userId: "user-1", archived: true})).items.length).toBe(1)
  })

  it("aggregates notifications into a digest", async () => {
    const {kernel} = await makeKernel({capabilities: ["foundation", "in-app", "email", "templates", "preferences", "digests"]})
    await kernel.templates.create({
      name: "inbox",
      category: "transactional",
      channels: ["in-app"],
      body: "Message {{text}}",
    })
    for (const text of ["un", "deux"]) {
      await kernel.notifications.send({
        userId: "user-1",
        recipient: "user-1",
        category: "transactional",
        template: "inbox",
        data: {text},
        channels: ["in-app"],
      })
    }
    const digest = await kernel.digests.create({userId: "user-1", category: "transactional"})
    expect(digest.notificationIds.length).toBe(2)
    const sent = await kernel.digests.run(digest.id)
    expect(sent.status).toBe("sent")
  })
})

describe("inbound webhooks", () => {
  it("verifies a signed unsubscribe and updates preferences", async () => {
    const {kernel, clock} = await makeKernel()
    const payload = {eventId: "evt-1", type: "unsubscribe", userId: "user-1", category: "marketing"}
    const raw = JSON.stringify(payload)
    const timestamp = String(clock.now())
    const signature = kernel.inbound.computeSignature(timestamp, raw)
    const result = await kernel.inbound.receive({
      source: "provider",
      payload,
      raw,
      timestamp,
      signature,
      eventId: "evt-1",
    })
    expect(result.message.status).toBe("processed")
    expect(result.action).toBe("unsubscribed")
    const preferences = await kernel.preferences.list({userId: "user-1", category: "marketing"})
    expect(preferences.every(preference => preference.enabled === false)).toBe(true)
  })

  it("rejects unsigned, replayed and tampered webhooks", async () => {
    const {kernel, clock} = await makeKernel()
    const payload = {eventId: "evt-2", type: "reply", userId: "user-1"}
    const raw = JSON.stringify(payload)
    await expect(kernel.inbound.receive({source: "provider", payload, raw})).rejects.toMatchObject({
      code: NOTIFY_ERRORS.INBOUND_UNSIGNED.code,
    })

    const timestamp = String(clock.now())
    const signature = kernel.inbound.computeSignature(timestamp, raw)
    await kernel.inbound.receive({source: "provider", payload, raw, timestamp, signature, eventId: "evt-2"})
    await expect(kernel.inbound.receive({source: "provider", payload, raw, timestamp, signature, eventId: "evt-2"})).rejects.toMatchObject({
      code: NOTIFY_ERRORS.INBOUND_REPLAY.code,
    })

    const tampered = raw.replace("user-1", "user-2")
    await expect(kernel.inbound.receive({
      source: "provider",
      payload: {...payload, eventId: "evt-3"},
      raw: tampered,
      timestamp,
      signature,
      eventId: "evt-3",
    })).rejects.toMatchObject({code: NOTIFY_ERRORS.INBOUND_UNSIGNED.code})
  })

  it("processes a bounce webhook and updates the delivery", async () => {
    const {kernel, clock} = await makeKernel()
    await seedTemplate(kernel)
    const sent = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
      channels: ["email"],
    })
    const emailDelivery = sent.deliveries.find(delivery => delivery.channel === "email")!
    const payload = {eventId: "evt-bounce", type: "bounce", deliveryId: emailDelivery.id, channel: "email"}
    const raw = JSON.stringify(payload)
    const timestamp = String(clock.now())
    const signature = kernel.inbound.computeSignature(timestamp, raw)
    const result = await kernel.inbound.receive({
      source: "provider",
      payload,
      raw,
      timestamp,
      signature,
      eventId: "evt-bounce",
    })
    expect(result.action).toBe("delivery-updated")
    const [delivery] = await kernel.notifications.deliveries(sent.notification.id)
    expect(delivery.status).toBe("bounced")
  })
})
