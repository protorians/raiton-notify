import {randomUUID} from "node:crypto"
import type {NotifyAdapter, NotifyAuditEntry, NotifyEventContext} from "../types.ts"

export interface AuditInput {
  action: string
  resource: string
  resourceId?: string
  outcome?: NotifyAuditEntry["outcome"]
  detail?: Record<string, unknown>
  context?: NotifyEventContext
}

/** Append-only audit trail used by CQRS, HTTP, MCP and the CLI. */
export class NotifyAuditService {
  constructor(
    private readonly adapter: NotifyAdapter,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async record(input: AuditInput): Promise<NotifyAuditEntry> {
    const entry: NotifyAuditEntry = {
      id: randomUUID(),
      tenantId: input.context?.tenantId,
      action: input.action,
      actorId: input.context?.actorId,
      correlationId: input.context?.correlationId,
      resource: input.resource,
      resourceId: input.resourceId,
      outcome: input.outcome ?? "success",
      detail: input.detail,
      createdAt: new Date(this.now()).toISOString(),
    }
    await this.adapter.appendAudit(entry)
    return entry
  }
}
