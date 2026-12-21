import {NOTIFY_ERRORS, NotifyError, isNotifyError} from "../errors.ts"
import type {NotifyContext} from "../scopes.ts"

function header(context: any, name: string): string | undefined {
  const headers = context?.req?.headers
  if (!headers) return undefined
  if (typeof headers.get === "function") return headers.get(name) ?? undefined
  return headers[name] ?? headers[name.toLowerCase()] ?? undefined
}

/** Converts domain errors to the stable HTTP envelope expected by Raiton. */
export async function run<T>(work: () => Promise<T> | T): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (isNotifyError(error)) {
      throw Object.assign(new Error(error.message), {
        status: error.status,
        statusCode: error.status,
        code: error.code,
        details: error.details,
        docsUrl: error.docsUrl,
      })
    }
    throw error
  }
}

/**
 * Server-side context always wins over client input. Tenant, actor and scopes
 * are read from the authenticated principal, never trusted from the body.
 */
export function requestContext(context: any): NotifyContext {
  const principal = context?.state?.authResult?.principal
    ?? context?.state?.auth?.result?.principal
    ?? context?.state?.principal
    ?? null
  const tenantId = principal?.attributes?.tenantId
    ?? principal?.attributes?.organizationId
    ?? context?.state?.tenantId
    ?? undefined
  const rawScopes = principal?.scopes
    ?? principal?.attributes?.scopes
    ?? context?.state?.scopes
    ?? []
  const scopes = Array.isArray(rawScopes)
    ? rawScopes.map(String)
    : String(rawScopes).split(/[\s,]+/).filter(Boolean)
  return {
    tenantId: tenantId ? String(tenantId) : undefined,
    actorId: principal?.id ? String(principal.id) : undefined,
    correlationId: context?.state?.requestId ? String(context.state.requestId) : header(context, "x-request-id"),
    scopes,
  }
}

export function unauthorized(): never {
  throw new NotifyError(NOTIFY_ERRORS.TENANT_FORBIDDEN, {
    surface: "http",
    hint: "Authentifiez la requête avant d'appeler @raiton/notify.",
  })
}

export {NotifyError}
