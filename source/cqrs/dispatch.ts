import {CommandBus, QueryBus} from "raiton/core"
import "./handlers.ts"
import {NotifyRuntime} from "../kernel.ts"
import {assertContractCapability} from "../capabilities.ts"
import {assertContractScopes, type NotifyContext} from "../scopes.ts"

type ContractReference = {name: string; version?: number}

const CONTEXT_FIELDS = ["tenantId", "actorId", "correlationId", "scopes"] as const

function mergeContext(payload: Record<string, any>, ctx: NotifyContext): Record<string, any> {
  const merged: Record<string, any> = {...payload}
  const kernel = NotifyRuntime.current
  for (const field of CONTEXT_FIELDS) {
    const value = (ctx as any)[field]
    if (value !== undefined && value !== null) merged[field] = value
  }
  // Multi-tenant mode never trusts a client-provided tenant declaration.
  if (kernel?.config.mode === "multi" && ctx.tenantId === undefined) {
    delete merged.tenantId
  }
  return merged
}

function assertGate(contract: ContractReference, ctx: NotifyContext, surface: string): void {
  const kernel = NotifyRuntime.require()
  assertContractCapability(kernel.config, contract.name, surface as any)
  assertContractScopes(ctx, contract.name, surface)
}

export async function dispatchCommand<T = any>(
  contract: ContractReference,
  payload: Record<string, any> = {},
  ctx: NotifyContext = {},
): Promise<T> {
  assertGate(contract, ctx, "cqrs")
  return CommandBus.current.execute<T>(contract as any, mergeContext(payload, ctx), {
    correlationId: ctx.correlationId ?? undefined,
  })
}

export async function dispatchQuery<T = any>(
  contract: ContractReference,
  payload: Record<string, any> = {},
  ctx: NotifyContext = {},
): Promise<T> {
  assertGate(contract, ctx, "cqrs")
  return QueryBus.current.execute<T>(contract as any, mergeContext(payload, ctx), {
    correlationId: ctx.correlationId ?? undefined,
  })
}

export function contextPayload(ctx: NotifyContext): Record<string, any> {
  return mergeContext({}, ctx)
}
