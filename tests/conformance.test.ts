import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import {
  assertContractCapability,
  assertSinglePackage,
  clearMount,
  duplicateRoots,
  MemoryNotifyAdapter,
  mountOnce,
  negotiateLocale,
  NOTIFY_ERRORS,
  notifyAgentTools,
  notifyHttpContracts,
  notifyMcpTools,
  notifyStudioResources,
  NotifyController,
  NotifyGraphQLResolver,
  planNotifyJobs,
  registerPackage,
  resetInstanceRegistryForTests,
  resolveNotifyConfig,
  type ChannelType,
  type NotificationProvider,
} from "../source/index.ts"
import {clean, makeKernel, seedTemplate, TestClock} from "./helpers.ts"

afterEach(() => {
  clean()
  resetInstanceRegistryForTests()
  delete process.env.INBOUND_WEBHOOK_SECRET
})

class ReversibleVault {
  encrypt(value: unknown): {value: string; blindIndex: string} {
    return {value: `vault:${Buffer.from(JSON.stringify(value)).toString("base64")}`, blindIndex: `blind:${String(value)}`}
  }

  decrypt(value: unknown): unknown {
    if (typeof value !== "string" || !value.startsWith("vault:")) return value
    return JSON.parse(Buffer.from(value.slice(6), "base64").toString("utf-8"))
  }
}

function plainContext(scopes: string[], tenantId?: string) {
  return {
    state: {
      authResult: {principal: {id: "api-key", attributes: {tenantId}, scopes}},
      requestId: "req-test",
    },
    req: {headers: new Headers()},
  }
}

describe("capabilities and surfaces", () => {
  it("filters routes, tools, resources and jobs by enabled capabilities", () => {
    const config = resolveNotifyConfig({capabilities: ["foundation", "email", "in-app"]})
    const http = notifyHttpContracts(config)
    expect(Object.keys(http)).toContain("send")
    expect(Object.keys(http)).toContain("inbox")
    expect(Object.keys(http)).not.toContain("templates")
    expect(Object.keys(http)).not.toContain("preferences")
    expect(Object.keys(http)).not.toContain("inbound")

    expect(notifyAgentTools(config).map(tool => tool.name).sort()).toEqual(["notify.send", "notify.status"])
    expect(notifyMcpTools(config).sort()).toEqual(["notify.inbox", "notify.send", "notify.status"])
    expect(notifyStudioResources(config).map(resource => resource.name).sort()).toEqual([
      "channels",
      "deliveries",
      "health",
      "inbox",
      "notifications",
    ])
    expect(planNotifyJobs(config).jobs.map(job => job.name)).toEqual(["notify.send"])
  })

  it("fails closed when a disabled capability is called on a surface or service", async () => {
    const {kernel} = await makeKernel({capabilities: ["foundation", "email"]})
    expect(() => assertContractCapability(kernel.config, "notify.template.create")).toThrow()
    await expect(kernel.templates.list()).rejects.toMatchObject({
      code: NOTIFY_ERRORS.CAPABILITY_DISABLED.code,
    })
    await expect(kernel.preferences.list()).rejects.toMatchObject({
      code: NOTIFY_ERRORS.CAPABILITY_DISABLED.code,
    })
    await expect(kernel.inbox.badge({userId: "user-1"})).rejects.toMatchObject({
      code: NOTIFY_ERRORS.CAPABILITY_DISABLED.code,
    })
  })

  it("runs the REST controller through the same CQRS handler and enforces scopes", async () => {
    const {kernel} = await makeKernel()
    await seedTemplate(kernel)
    const controller = new NotifyController()
    const health = await controller.health()
    expect(health.adapter).toBe("memory")

    const body = {
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
    }
    await expect(controller.send(body, plainContext([]))).rejects.toMatchObject({
      code: NOTIFY_ERRORS.PERMISSION_DENIED.code,
    })
    const sent: any = await controller.send(body, plainContext(["notify:send"]))
    expect(sent.notification.status).not.toBe("failed")

    const resolver = new NotifyGraphQLResolver()
    const healthGql: any = await resolver.health(plainContext(["notify:read"]))
    expect(healthGql.status).not.toBe("unhealthy")
    await expect(resolver.health(plainContext([]))).rejects.toMatchObject({
      code: NOTIFY_ERRORS.PERMISSION_DENIED.code,
    })
  })
})

describe("foundation hardening", () => {
  it("refuses an adapter missing named operations before the first request", async () => {
    const adapter = new MemoryNotifyAdapter()
    ;(adapter as any).deleteNotification = undefined
    await expect(makeKernel({}, {adapter})).rejects.toMatchObject({
      code: NOTIFY_ERRORS.ADAPTER_INCOMPLETE.code,
      details: {missing: ["deleteNotification"]},
    })
  })

  it("detects duplicate physical copies and mounts idempotently", () => {
    expect(duplicateRoots(["/a", "/a", "/b"])).toEqual(["/a", "/b"])
    registerPackage("/tmp/other-notify-copy")
    expect(() => assertSinglePackage()).toThrow()
    const first = mountOnce("hot-reload", () => ({value: 1}))
    const second = mountOnce("hot-reload", () => ({value: 2}))
    expect(first.created).toBe(true)
    expect(second.created).toBe(false)
    expect(second.value).toBe(first.value)
    clearMount("hot-reload")
  })

  it("refuses incompatible contract versions and invalid config cycles", async () => {
    await expect(makeKernel({}, {contractVersion: "2.0.0"})).rejects.toMatchObject({
      code: NOTIFY_ERRORS.CONTRACT_INCOMPATIBLE.code,
      details: {hint: expect.stringContaining("docs/migration.md")},
    })
    expect(() => resolveNotifyConfig({
      channels: {
        email: {enabled: true, provider: "memory-email", fallback: ["in-app"]},
        "in-app": {enabled: true, provider: "memory-in-app", fallback: ["email"]},
      },
    })).toThrow()
    expect(() => resolveNotifyConfig({
      quietHours: {start: "22:00", end: "08:00", timeZone: "Mars/Olympus"},
    })).toThrow()
  })
})

describe("multi-tenant isolation", () => {
  it("requires a tenant in multi mode and never leaks across tenants", async () => {
    const {kernel} = await makeKernel({mode: "multi"})
    const input = {
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      data: {body: "Bonjour"},
    }
    await expect(kernel.notifications.send(input)).rejects.toMatchObject({code: NOTIFY_ERRORS.TENANT_FORBIDDEN.code})
    await expect(kernel.preferences.set({
      userId: "user-1",
      channel: "email",
      category: "transactional",
      enabled: false,
    })).rejects.toMatchObject({code: NOTIFY_ERRORS.TENANT_FORBIDDEN.code})
    await expect(kernel.templates.create({
      name: "global",
      category: "transactional",
      channels: ["email"],
      body: "x",
    })).rejects.toMatchObject({code: NOTIFY_ERRORS.TENANT_FORBIDDEN.code})

    await kernel.templates.create({
      name: "welcome",
      category: "transactional",
      channels: ["email"],
      body: "Bonjour {{name}}",
      tenantId: "alpha",
    })
    await expect(kernel.templates.render("welcome", {variables: {name: "Ada"}}, "beta")).rejects.toMatchObject({
      code: NOTIFY_ERRORS.TEMPLATE_NOT_FOUND.code,
    })
    const alpha = await kernel.notifications.send({...input, template: "welcome", data: {name: "Ada"}, tenantId: "alpha"})
    expect(alpha.notification.tenantId).toBe("alpha")
    await expect(kernel.notifications.get(alpha.notification.id, "beta")).rejects.toMatchObject({
      code: NOTIFY_ERRORS.TENANT_FORBIDDEN.code,
    })
    await expect(kernel.inbox.badge({userId: "user-1"})).rejects.toMatchObject({code: NOTIFY_ERRORS.TENANT_FORBIDDEN.code})
  })
})

describe("delivery resilience", () => {
  it("retries providers with backoff and records the attempt count and cost", async () => {
    const delays: number[] = []
    const {kernel} = await makeKernel(
      {retry: {attempts: 3, backoffMs: 5, timeoutMs: 100}},
      {sleep: async ms => { delays.push(ms) }},
    )
    let calls = 0
    const provider: NotificationProvider = {
      name: "flaky-email",
      channel: "email",
      async send() {
        calls += 1
        return calls < 3 ? {ok: false, error: "boom"} : {ok: true, externalId: "ext-1", cost: 0.25}
      },
    }
    kernel.channels.registerProvider(provider)
    await kernel.channels.setChannel({type: "email", provider: "flaky-email", fallback: []})
    const result = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      data: {body: "Bonjour"},
      channels: ["email"],
    })
    expect(calls).toBe(3)
    expect(delays).toEqual([5, 10])
    expect(result.deliveries[0]!.attempt).toBe(3)
    expect(result.deliveries[0]!.cost).toBe(0.25)
    expect(result.status).not.toBe("failed")
  })

  it("applies the declared fallback chain and marks partial delivery", async () => {
    const {kernel} = await makeKernel({retry: {attempts: 1, backoffMs: 0, timeoutMs: 100}})
    kernel.channels.registerProvider({
      name: "down-email",
      channel: "email",
      async send() { return {ok: false, error: "down"} },
    })
    await kernel.channels.setChannel({type: "email", provider: "down-email", fallback: ["in-app"]})
    const result = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      data: {body: "Bonjour"},
      channels: ["email"],
    })
    expect(result.status).toBe("partial")
    expect(result.deliveries.map(delivery => [delivery.channel, delivery.status]).sort()).toEqual([
      ["email", "failed"],
      ["in-app", "delivered"],
    ])
  })

  it("times out a slow provider and exposes the failure", async () => {
    const {kernel} = await makeKernel({retry: {attempts: 1, backoffMs: 0, timeoutMs: 20}})
    kernel.channels.registerProvider({
      name: "slow-email",
      channel: "email",
      send: () => new Promise(() => {}),
    })
    await kernel.channels.setChannel({type: "email", provider: "slow-email", fallback: []})
    const result = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      data: {body: "Bonjour"},
      channels: ["email"],
    })
    expect(result.status).toBe("failed")
    expect(result.deliveries[0]!.error).toContain("provider-timeout")
  })

  it("refuses sends beyond a channel quota and reports it in health", async () => {
    const {kernel} = await makeKernel({retry: {attempts: 1, backoffMs: 0, timeoutMs: 100}})
    await kernel.channels.setChannel({type: "email", limits: {perDay: 1}, fallback: []})
    const input = {
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      data: {body: "Bonjour"},
      channels: ["email"] as ChannelType[],
    }
    await kernel.notifications.send(input)
    await expect(kernel.notifications.send(input)).rejects.toMatchObject({
      code: NOTIFY_ERRORS.BUDGET_EXCEEDED.code,
      details: {channel: "email", dimension: "perDay", limit: 1},
    })
    const health = await kernel.health()
    const quota = health.checks.find(check => check.name === "quotas")
    expect(quota?.status).toBe("fail")
    expect(quota?.message).toContain("perDay")
    expect(quota?.remediation).toContain("limite")
  })
})

describe("preferences, locale and digests", () => {
  it("freezes preference decisions at send time and traces them in the audit", async () => {
    const {kernel, adapter} = await makeKernel()
    await seedTemplate(kernel)
    kernel.registerHooks({
      deliver: async message => {
        if (message.channel === "email") {
          await kernel.preferences.set({
            userId: "user-1",
            channel: "in-app",
            category: "transactional",
            enabled: false,
          })
        }
        return {ok: true, externalId: `${message.channel}-ok`}
      },
    })
    const result = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
    })
    expect(result.deliveries.map(delivery => delivery.channel).sort()).toEqual(["email", "in-app"])
    expect((result.notification.frozenPreferences as any)["in-app"].enabled).not.toBe(false)
    const audit = (await adapter.listAudit({action: "notification.send"})).at(-1)
    expect((audit?.detail?.frozen as any)["in-app"].enabled).not.toBe(false)
  })

  it("negotiates locale across template versions and exposes deprecation sunset", async () => {
    expect(negotiateLocale("en-US", ["en", "fr"], "fr")).toBe("en")
    expect(negotiateLocale("fr-CA", ["en", "fr"], "fr")).toBe("fr")
    expect(negotiateLocale("de", ["en", "fr"], "fr")).toBe("fr")

    const {kernel} = await makeKernel({templates: {strict: true, allowDeprecated: true}})
    await kernel.templates.create({
      name: "multi",
      category: "transactional",
      channels: ["email"],
      body: "Hello {{name}}",
      subject: "Hi {{name}}",
      locale: "en",
      version: "1.0.0",
    })
    await kernel.templates.addVersion({
      template: "multi",
      body: "Bonjour {{name}}",
      locale: "fr",
      version: "2.0.0",
      sunsetAt: "2027-01-01T00:00:00.000Z",
    })
    const english = await kernel.templates.render("multi", {locale: "en-US", variables: {name: "Ada"}})
    expect(english.body).toBe("Hello Ada")
    expect(english.deprecated).toBe(true)
    expect(english.sunsetAt).toBe("2027-01-01T00:00:00.000Z")
    const french = await kernel.templates.render("multi", {locale: "fr-CA", variables: {name: "Ada"}})
    expect(french.body).toBe("Bonjour Ada")

    await kernel.preferences.set({
      userId: "user-1",
      channel: "email",
      category: "transactional",
      enabled: true,
      locale: "en-US",
    })
    const sent = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "multi",
      data: {name: "Ada"},
      channels: ["email"],
    })
    expect(sent.notification.locale).toBe("en")
    expect(sent.rendered?.body).toBe("Hello Ada")
  })

  it("uses organization defaults for locale, quiet hours and digest time zone", async () => {
    const clock = new TestClock(Date.parse("2026-01-01T23:00:00.000Z"))
    const {kernel} = await makeKernel({}, {clock})
    kernel.registerHooks({
      organizationDefaults: () => ({timeZone: "Europe/Paris", locale: "en"}),
    })
    const decision = await kernel.preferences.decide({
      userId: "user-1",
      channel: "email",
      category: "marketing",
      priority: "normal",
    })
    expect(decision.frozen.timeZone).toBe("Europe/Paris")
    expect(decision.locale).toBe("en")
    // 23:00 UTC is 00:00 in Paris, inside 22:00–08:00 quiet hours.
    expect(decision.allowed).toBe(false)
    expect(decision.reason).toBe("quiet-hours")

    const digest = await kernel.digests.create({userId: "user-1", category: "marketing"})
    expect(digest.timeZone).toBe("Europe/Paris")
    expect(digest.locale).toBe("en")
    const same = await kernel.digests.create({userId: "user-1", category: "marketing"})
    expect(same.id).toBe(digest.id)
    const unsubscribed = await kernel.digests.unsubscribe(digest.id)
    expect(unsubscribed.status).toBe("cancelled")
    expect((await kernel.digests.run(digest.id)).status).toBe("cancelled")
  })

  it("cancels a digest if the user unsubscribed before run", async () => {
    const {kernel} = await makeKernel()
    kernel.registerHooks({organizationDefaults: () => ({timeZone: "UTC", locale: "fr"})})
    const digest = await kernel.digests.create({userId: "user-1", category: "marketing"})
    await kernel.preferences.unsubscribe({userId: "user-1", category: "marketing"})
    expect((await kernel.digests.run(digest.id)).status).toBe("cancelled")
  })
})

describe("delivery events, suppression and inbound security", () => {
  it("publishes bounce events, suppresses the recipient and skips future sends", async () => {
    const {kernel, adapter} = await makeKernel()
    const events: Array<{name: string; payload: Record<string, unknown>}> = []
    for (const name of ["NotifyBounced", "NotifyComplained", "NotifyRecipientSuppressed"]) {
      kernel.on(name, (eventName, payload) => { events.push({name: eventName, payload}) })
    }
    await seedTemplate(kernel)
    const sent = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
      channels: ["email"],
    })
    const delivery = sent.deliveries[0]!
    await kernel.notifications.recordDeliveryEvent({
      deliveryId: delivery.id,
      channel: "email",
      status: "bounced",
      error: "mailbox does not exist",
    })
    expect(events.map(event => event.name)).toEqual(["NotifyBounced", "NotifyRecipientSuppressed"])
    const suppressions = await adapter.listSuppressions({channel: "email", recipient: "ada@example.com"})
    expect(suppressions.length).toBe(1)
    expect(suppressions[0]!.permanent).toBe(true)

    const again = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
      channels: ["email"],
    })
    expect(again.status).toBe("undeliverable")
    expect(again.deliveries).toEqual([expect.objectContaining({status: "skipped", error: "recipient-suppressed"})])
  })

  it("scans and stores inbound attachments before processing, failing closed", async () => {
    const {kernel, clock, adapter} = await makeKernel()
    const scanned: unknown[] = []
    kernel.registerHooks({
      scanAttachment: async ({attachment}) => {
        scanned.push(attachment)
        return {safe: !(attachment as any).malicious, reason: "malware"}
      },
      storeAttachment: async ({inboundId}) => ({id: `stored-${inboundId.slice(0, 4)}`, url: "storage://x"}),
    })
    const payload = {eventId: "evt-att", type: "reply", userId: "user-1", attachments: [{name: "safe.pdf"}]}
    const raw = JSON.stringify(payload)
    const timestamp = String(clock.now())
    const signature = kernel.inbound.computeSignature(timestamp, raw)
    const result = await kernel.inbound.receive({
      source: "provider",
      payload,
      raw,
      timestamp,
      signature,
      eventId: "evt-att",
    })
    expect(scanned.length).toBe(1)
    expect(result.message.attachments?.length).toBe(1)
    expect(result.message.attachments?.[0]?.scanned).toBe(true)

    const evil = {eventId: "evt-evil", type: "reply", userId: "user-1", attachments: [{name: "evil.exe", malicious: true}]}
    const evilRaw = JSON.stringify(evil)
    const evilSignature = kernel.inbound.computeSignature(timestamp, evilRaw)
    await expect(kernel.inbound.receive({
      source: "provider",
      payload: evil,
      raw: evilRaw,
      timestamp,
      signature: evilSignature,
      eventId: "evt-evil",
    })).rejects.toMatchObject({
      code: NOTIFY_ERRORS.INBOUND_ATTACHMENT_REJECTED.code,
      details: {reason: "malware"},
    })
    const rejected = (await adapter.listInbound({source: "provider"})).find(message => message.payload.eventId === "evt-evil")
    expect(rejected?.status).toBe("rejected")
  })

  it("requires an event id for signed webhooks and scopes replay detection by tenant", async () => {
    const {kernel: single, clock} = await makeKernel()
    const payload = {type: "reply", userId: "user-1"}
    const raw = JSON.stringify(payload)
    const timestamp = String(clock.now())
    const signature = single.inbound.computeSignature(timestamp, raw)
    await expect(single.inbound.receive({
      source: "provider",
      payload,
      raw,
      timestamp,
      signature,
    })).rejects.toMatchObject({
      code: NOTIFY_ERRORS.INBOUND_INVALID.code,
      details: {field: "eventId"},
    })

    const {kernel: multi} = await makeKernel({mode: "multi"})
    const signedPayload = {eventId: "evt-shared", type: "reply", userId: "user-1"}
    const signedRaw = JSON.stringify(signedPayload)
    const signedTimestamp = String(clock.now())
    const signed = multi.inbound.computeSignature(signedTimestamp, signedRaw)
    await multi.inbound.receive({
      source: "provider",
      payload: signedPayload,
      raw: signedRaw,
      timestamp: signedTimestamp,
      signature: signed,
      eventId: "evt-shared",
      tenantId: "alpha",
    })
    await multi.inbound.receive({
      source: "provider",
      payload: signedPayload,
      raw: signedRaw,
      timestamp: signedTimestamp,
      signature: signed,
      eventId: "evt-shared",
      tenantId: "beta",
    })
    await expect(multi.inbound.receive({
      source: "provider",
      payload: signedPayload,
      raw: signedRaw,
      timestamp: signedTimestamp,
      signature: signed,
      eventId: "evt-shared",
      tenantId: "alpha",
    })).rejects.toMatchObject({code: NOTIFY_ERRORS.INBOUND_REPLAY.code})
  })

  it("expires replay entries after the configured anti-replay TTL", async () => {
    const {kernel, clock} = await makeKernel({inbound: {antiReplayTtlSeconds: 60}})
    const payload = {eventId: "evt-ttl", type: "reply", userId: "user-1"}
    const raw = JSON.stringify(payload)
    const timestamp = String(clock.now())
    const signature = kernel.inbound.computeSignature(timestamp, raw)
    await kernel.inbound.receive({source: "provider", payload, raw, timestamp, signature, eventId: "evt-ttl"})
    await expect(kernel.inbound.receive({
      source: "provider",
      payload,
      raw,
      timestamp,
      signature,
      eventId: "evt-ttl",
    })).rejects.toMatchObject({code: NOTIFY_ERRORS.INBOUND_REPLAY.code})
    clock.advance(120_000)
    const accepted = await kernel.inbound.receive({
      source: "provider",
      payload,
      raw,
      timestamp,
      signature,
      eventId: "evt-ttl",
    })
    expect(accepted.message.status).toBe("processed")
  })

  it("processes inbound unsubscribe even when the preferences admin capability is disabled", async () => {
    const {kernel, clock, adapter} = await makeKernel({
      capabilities: ["foundation", "email", "sms", "push", "templates", "inbound"],
    })
    const payload = {eventId: "evt-unsub", type: "unsubscribe", userId: "user-1", category: "marketing"}
    const raw = JSON.stringify(payload)
    const timestamp = String(clock.now())
    const signature = kernel.inbound.computeSignature(timestamp, raw)
    const result = await kernel.inbound.receive({
      source: "provider",
      payload,
      raw,
      timestamp,
      signature,
      eventId: "evt-unsub",
    })
    expect(result.action).toBe("unsubscribed")
    const preferences = await adapter.listPreferences({userId: "user-1", category: "marketing"})
    expect(preferences.length).toBeGreaterThan(0)
    expect(preferences.every(preference => preference.enabled === false)).toBe(true)
    const subscription = await adapter.findSubscription({userId: "user-1", category: "marketing"})
    expect(subscription?.status).toBe("unsubscribed")
  })
})

describe("privacy, retention and observability", () => {
  it("protects classified fields at rest and unprotects them on read", async () => {
    const {kernel, adapter} = await makeKernel()
    const vault = new ReversibleVault()
    kernel.registerHooks({
      protect: ({field, value}) => field === "recipient" ? vault.encrypt(value) : null,
      unprotect: ({field, value}) => field === "recipient" ? {value: vault.decrypt(value)} : null,
    })
    await seedTemplate(kernel)
    const sent = await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
      channels: ["email"],
    })
    const raw = await adapter.getNotification(sent.notification.id)
    expect(raw?.recipient).toStartWith("vault:")
    expect(raw?.blindIndexes?.recipient).toBe("blind:ada@example.com")
    expect(raw?.recipient).not.toContain("ada@example.com")
    const readable = await kernel.notifications.get(sent.notification.id)
    expect(readable.recipient).toBe("ada@example.com")
  })

  it("exports and erases subject data with compliance proof hooks", async () => {
    const {kernel, adapter} = await makeKernel()
    const proofs: string[] = []
    kernel.registerHooks({onDsr: input => { proofs.push(input.action) }})
    await seedTemplate(kernel)
    await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      template: "welcome",
      data: {name: "Ada"},
      channels: ["email"],
    })
    await kernel.preferences.set({userId: "user-1", channel: "email", category: "marketing", enabled: false})
    const exported = await kernel.privacy.exportUser("user-1")
    expect(exported.notifications.length).toBe(1)
    expect(exported.preferences.length).toBe(1)
    const erased = await kernel.privacy.eraseUser("user-1")
    expect(erased.counts.notifications).toBe(1)
    expect(erased.counts.preferences).toBe(1)
    expect(proofs).toEqual(["export", "erase"])
    expect((await adapter.listNotifications({userId: "user-1"})).length).toBe(0)
    expect((await adapter.listPreferences({userId: "user-1"})).length).toBe(0)
    const audit = await adapter.listAudit({action: "privacy.erase"})
    expect(audit.length).toBe(1)

    const {kernel: multi} = await makeKernel({mode: "multi"})
    await expect(multi.privacy.exportUser("user-1")).rejects.toMatchObject({code: NOTIFY_ERRORS.TENANT_FORBIDDEN.code})
  })

  it("runs retention with proof and removes expired records", async () => {
    const clock = new TestClock(Date.parse("2026-01-01T12:00:00.000Z"))
    const {kernel, adapter} = await makeKernel({
      retention: {notificationsDays: 1, deliveriesDays: 1, inboundDays: 1},
    }, {clock})
    const proofs: Array<{entity: string; removed: number}> = []
    kernel.registerHooks({onRetention: input => { proofs.push({entity: input.entity, removed: input.removed}) }})
    await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      data: {body: "Bonjour"},
      channels: ["email"],
    })
    clock.advance(2 * 86_400_000)
    const report = await kernel.privacy.runRetention()
    expect(report.removed.notifications).toBe(1)
    expect(report.removed.deliveries).toBe(1)
    expect(proofs.map(proof => proof.entity).sort()).toEqual(["Delivery", "Notification"])
    expect((await adapter.listNotifications()).length).toBe(0)
    expect((await adapter.listDeliveries()).length).toBe(0)
    expect((await adapter.listAudit({action: "retention.run"})).length).toBe(2)
  })

  it("emits metrics only when observability is enabled and never leaks personal data", async () => {
    const disabledMetrics: unknown[] = []
    const {kernel: disabled} = await makeKernel()
    disabled.registerHooks({observe: input => { disabledMetrics.push(input) }})
    await disabled.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      data: {body: "Bonjour"},
      channels: ["email"],
    })
    expect(disabledMetrics.length).toBe(0)

    const metrics: Array<{metric: string; value: number; tags?: Record<string, string>}> = []
    const {kernel} = await makeKernel({observability: {enabled: true}})
    kernel.registerHooks({observe: input => { metrics.push(input) }})
    const events: unknown[] = []
    kernel.on("NotifySent", (_name, payload) => { events.push(payload) })
    await kernel.notifications.send({
      userId: "user-1",
      recipient: "ada@example.com",
      category: "transactional",
      data: {body: "Bonjour"},
      channels: ["email"],
    })
    expect(metrics.some(entry => entry.metric === "notify.delivery" && entry.tags?.channel === "email")).toBe(true)
    expect(metrics.some(entry => entry.metric === "notify.cost")).toBe(true)
    expect(JSON.stringify(metrics)).not.toContain("ada@example.com")
    expect(JSON.stringify(events)).not.toContain("ada@example.com")
  })
})
