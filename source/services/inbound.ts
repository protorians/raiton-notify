import {createHmac, randomUUID, timingSafeEqual} from "node:crypto"
import type {
  InboundInput,
  InboundMessage,
  InboundResult,
  NotifyAdapter,
  NotifyConfig,
  NotifyEventContext,
} from "../types.ts"
import {NOTIFY_ERRORS, NotifyError} from "../errors.ts"
import {assertCapability} from "../capabilities.ts"
import type {NotifyAuditService} from "./audit.ts"
import type {NotifyHookRegistry} from "./hooks.ts"
import type {NotificationService} from "./notifications.ts"
import type {PreferenceService} from "./preferences.ts"

export interface InboundServiceDeps {
  audit: NotifyAuditService
  hooks?: NotifyHookRegistry
  preferences: PreferenceService
  notifications: NotificationService
  now: () => number
  secret?: string
  emit: (name: string, payload: Record<string, unknown>, context?: NotifyEventContext) => Promise<void>
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

export class InboundService {
  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly config: NotifyConfig,
    private readonly deps: InboundServiceDeps,
  ) {}

  private requireTenant(tenantId?: string): void {
    if (this.config.mode === "multi" && !tenantId) {
      throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {surface: "inbound"})
    }
  }

  computeSignature(timestamp: string, raw: string): string {
    const secret = this.deps.secret ?? process.env[this.config.inbound.secretEnv]
    if (!secret) throw new NotifyError(NOTIFY_ERRORS.SECRET_MISSING, {env: this.config.inbound.secretEnv})
    return createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex")
  }

  async receive(input: InboundInput): Promise<InboundResult> {
    assertCapability(this.config, "inbound", {surface: "service", operation: "inbound.receive"})
    this.requireTenant(input.tenantId)
    const source = String(input.source ?? "").trim()
    if (!source) throw new NotifyError(NOTIFY_ERRORS.INBOUND_INVALID, {field: "source"})
    const raw = input.raw ?? JSON.stringify(input.payload ?? {})
    const context: NotifyEventContext = {tenantId: input.tenantId}

    if (this.config.inbound.requireSignature) {
      const secret = this.deps.secret ?? process.env[this.config.inbound.secretEnv]
      if (!secret) {
        throw new NotifyError(NOTIFY_ERRORS.SECRET_MISSING, {env: this.config.inbound.secretEnv})
      }
      if (!input.signature || !input.timestamp) {
        await this.reject(source, "signature-missing", input.eventId, context)
        throw new NotifyError(NOTIFY_ERRORS.INBOUND_UNSIGNED, {source})
      }
      const timestamp = Number(input.timestamp)
      if (!Number.isFinite(timestamp)) {
        await this.reject(source, "timestamp-invalid", input.eventId, context)
        throw new NotifyError(NOTIFY_ERRORS.INBOUND_UNSIGNED, {source, reason: "timestamp-invalid"})
      }
      const skew = Math.abs(this.deps.now() - timestamp)
      if (skew > this.config.inbound.toleranceSeconds * 1_000) {
        await this.reject(source, "timestamp-expired", input.eventId, context)
        throw new NotifyError(NOTIFY_ERRORS.INBOUND_UNSIGNED, {source, reason: "timestamp-expired"})
      }
      const expected = createHmac("sha256", secret).update(`${input.timestamp}.${raw}`).digest("hex")
      const provided = input.signature.replace(/^sha256=/, "")
      if (!safeEqual(expected, provided)) {
        await this.reject(source, "signature-invalid", input.eventId, context)
        throw new NotifyError(NOTIFY_ERRORS.INBOUND_UNSIGNED, {source})
      }
    }

    const eventId = input.eventId ?? String(input.payload?.eventId ?? input.payload?.id ?? "")
    if (!eventId && this.config.inbound.requireSignature) {
      await this.reject(source, "event-id-missing", undefined, context)
      throw new NotifyError(NOTIFY_ERRORS.INBOUND_INVALID, {
        field: "eventId",
        hint: "Un identifiant d'événement est requis pour l'anti-rejeu.",
      })
    }
    if (eventId) {
      const existing = await this.adapter.findInboundEvent(eventId, input.tenantId)
      if (existing) {
        const age = this.deps.now() - Date.parse(existing.receivedAt)
        if (!Number.isFinite(age) || age <= this.config.inbound.antiReplayTtlSeconds * 1_000) {
          await this.reject(source, "replay", eventId, context)
          throw new NotifyError(NOTIFY_ERRORS.INBOUND_REPLAY, {source, eventId})
        }
        await this.adapter.deleteInbound(existing.id)
      }
    }

    const category = this.categoryOf(input.payload)
    const now = new Date(this.deps.now()).toISOString()
    const message: InboundMessage = {
      id: randomUUID(),
      tenantId: input.tenantId,
      source,
      category,
      signatureValid: this.config.inbound.requireSignature,
      payload: {...input.payload, eventId},
      status: "received",
      receivedAt: now,
    }

    const attachments = Array.isArray(input.payload.attachments) ? input.payload.attachments : []
    if (attachments.length > 0) {
      try {
        message.attachments = await this.processAttachments(source, message.id, attachments)
      } catch (error) {
        message.status = "rejected"
        message.processedAt = new Date(this.deps.now()).toISOString()
        await this.adapter.saveInbound(message)
        await this.reject(source, error instanceof NotifyError ? error.code : "attachment-rejected", eventId, context)
        throw error
      }
    }
    await this.adapter.saveInbound(message)

    let action = "routed"
    try {
      if (category === "unsubscribe") {
        const userId = String(input.payload.userId ?? input.payload.recipient ?? "")
        const userCategory = String(input.payload.category ?? "marketing")
        if (!userId) throw new NotifyError(NOTIFY_ERRORS.INBOUND_INVALID, {field: "userId"})
        const channels = Array.isArray(input.payload.channels)
          ? input.payload.channels as any
          : undefined
        await this.deps.preferences.unsubscribe({
          userId,
          category: userCategory,
          channels,
          tenantId: input.tenantId,
          actor: {actorId: `inbound:${source}`},
          internal: true,
        })
        action = "unsubscribed"
      } else if (category === "bounce" || category === "complaint") {
        const channel = (input.payload.channel ?? "email") as any
        await this.deps.notifications.recordDeliveryEvent({
          deliveryId: input.payload.deliveryId ? String(input.payload.deliveryId) : undefined,
          notificationId: input.payload.notificationId ? String(input.payload.notificationId) : undefined,
          channel,
          status: category === "bounce" ? "bounced" : "complained",
          externalId: input.payload.externalId ? String(input.payload.externalId) : undefined,
          error: input.payload.reason ? String(input.payload.reason) : category,
          tenantId: input.tenantId,
        })
        action = "delivery-updated"
      }
      message.status = "processed"
      message.processedAt = new Date(this.deps.now()).toISOString()
      await this.adapter.saveInbound(message)
    } catch (error: any) {
      message.status = "rejected"
      message.processedAt = new Date(this.deps.now()).toISOString()
      await this.adapter.saveInbound(message)
      await this.deps.audit.record({
        action: "inbound.reject",
        resource: "inbound",
        resourceId: message.id,
        outcome: "failure",
        context,
        detail: {source, reason: error?.code ?? error?.message ?? String(error)},
      })
      throw error
    }

    await this.deps.audit.record({
      action: "inbound.receive",
      resource: "inbound",
      resourceId: message.id,
      context,
      detail: {source, category, action, attachments: message.attachments?.length ?? 0},
    })
    await this.deps.emit("NotifyInboundReceived", {
      inboundId: message.id,
      source,
      category,
      status: message.status,
    }, context)
    return {message, action}
  }

  async list(filter: Parameters<NotifyAdapter["listInbound"]>[0] = {}): Promise<InboundMessage[]> {
    assertCapability(this.config, "inbound", {surface: "service", operation: "inbound.list"})
    this.requireTenant(filter.tenantId)
    return this.adapter.listInbound(filter)
  }

  private async processAttachments(
    source: string,
    inboundId: string,
    attachments: unknown[],
  ): Promise<Array<{id: string; url?: string; scanned: boolean}>> {
    const stored: Array<{id: string; url?: string; scanned: boolean}> = []
    for (const attachment of attachments) {
      let scan
      try {
        scan = await this.deps.hooks?.scanAttachment({source, attachment})
      } catch (error: any) {
        throw new NotifyError(NOTIFY_ERRORS.INBOUND_ATTACHMENT_REJECTED, {
          source,
          reason: error?.message ?? "scanner-error",
        })
      }
      if (!scan) {
        throw new NotifyError(NOTIFY_ERRORS.INBOUND_ATTACHMENT_REJECTED, {
          source,
          reason: "scanner-missing",
          hint: "Configurez le hook scanAttachment via @raiton/storage avant d'accepter des pièces jointes.",
        })
      }
      if (!scan.safe) {
        throw new NotifyError(NOTIFY_ERRORS.INBOUND_ATTACHMENT_REJECTED, {
          source,
          reason: scan.reason ?? "malicious",
        })
      }
      let saved
      try {
        saved = await this.deps.hooks?.storeAttachment({source, inboundId, attachment})
      } catch (error: any) {
        throw new NotifyError(NOTIFY_ERRORS.INBOUND_ATTACHMENT_REJECTED, {
          source,
          reason: error?.message ?? "storage-error",
        })
      }
      if (!saved) {
        throw new NotifyError(NOTIFY_ERRORS.INBOUND_ATTACHMENT_REJECTED, {
          source,
          reason: "storage-missing",
          hint: "Configurez le hook storeAttachment via @raiton/storage.",
        })
      }
      stored.push({id: saved.id, url: saved.url, scanned: true})
    }
    return stored
  }

  private categoryOf(payload: Record<string, unknown>): InboundMessage["category"] {
    const raw = String(payload.type ?? payload.event ?? payload.category ?? payload.status ?? "").toLowerCase()
    if (raw.includes("unsubscribe") || raw.includes("opt-out")) return "unsubscribe"
    if (raw.includes("bounce")) return "bounce"
    if (raw.includes("complaint") || raw.includes("spam")) return "complaint"
    if (raw.includes("reply") || raw.includes("inbound")) return "reply"
    return "unknown"
  }

  private async reject(source: string, reason: string, eventId: string | undefined, context: NotifyEventContext): Promise<void> {
    await this.deps.audit.record({
      action: "inbound.reject",
      resource: "inbound",
      outcome: "denied",
      context,
      detail: {source, reason, eventId},
    })
    await this.deps.emit("NotifyInboundRejected", {source, reason, eventId}, context)
  }
}
