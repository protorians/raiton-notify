/**
 * Stable public error catalogue.
 *
 * Codes never vary with the existence of a record or a tenant, and are safe to
 * expose to an API client. The message is French by default.
 */
export interface NotifyErrorDefinition {
  code: string
  status: number
  message: string
  docsUrl?: string
}

const DOCS = "https://github.com/protorians/raiton-notify/blob/main/docs/errors.md"

function define(code: string, status: number, message: string): NotifyErrorDefinition {
  return {code, status, message, docsUrl: `${DOCS}#${code.toLowerCase()}`}
}

export const NOTIFY_ERRORS = {
  CONFIG_INVALID: define("NOTIFY_CONFIG_INVALID", 500, "La configuration de notification est invalide."),
  CONTRACT_INCOMPATIBLE: define("NOTIFY_CONTRACT_INCOMPATIBLE", 500, "Le contrat du module est incompatible avec cette version du runtime."),
  CAPABILITY_UNKNOWN: define("NOTIFY_CAPABILITY_UNKNOWN", 500, "La capacité demandée est inconnue."),
  CAPABILITY_DEPENDENCY: define("NOTIFY_CAPABILITY_DEPENDENCY", 500, "Une dépendance de capacité est manquante."),
  CAPABILITY_NOT_IMPLEMENTED: define("NOTIFY_CAPABILITY_NOT_IMPLEMENTED", 501, "Cette capacité n'est pas encore implémentée."),
  CAPABILITY_DISABLED: define("NOTIFY_CAPABILITY_DISABLED", 403, "Cette capacité est désactivée."),
  SECRET_MISSING: define("NOTIFY_SECRET_MISSING", 500, "Un secret requis est absent de l'environnement."),
  ADAPTER_MISSING: define("NOTIFY_ADAPTER_MISSING", 500, "Aucun adaptateur de persistance n'est configuré."),
  ADAPTER_INCOMPLETE: define("NOTIFY_ADAPTER_INCOMPLETE", 500, "L'adaptateur de persistance est incomplet."),
  DUPLICATE_PACKAGE: define("NOTIFY_DUPLICATE_PACKAGE", 500, "Plusieurs copies physiques du module ont été chargées dans le processus."),
  TENANT_REQUIRED: define("NOTIFY_TENANT_REQUIRED", 403, "Un tenant est requis."),
  TENANT_FORBIDDEN: define("NOTIFY_TENANT_FORBIDDEN", 403, "Accès refusé."),
  PERMISSION_DENIED: define("NOTIFY_PERMISSION_DENIED", 403, "Permission refusée."),
  CHANNEL_UNKNOWN: define("NOTIFY_CHANNEL_UNKNOWN", 422, "Le canal demandé est inconnu."),
  CHANNEL_DISABLED: define("NOTIFY_CHANNEL_DISABLED", 403, "Ce canal est désactivé."),
  PROVIDER_MISSING: define("NOTIFY_PROVIDER_MISSING", 500, "Aucun fournisseur n'est enregistré pour ce canal."),
  PROVIDER_UNAVAILABLE: define("NOTIFY_PROVIDER_UNAVAILABLE", 503, "Le fournisseur est indisponible."),
  TEMPLATE_NOT_FOUND: define("NOTIFY_TEMPLATE_NOT_FOUND", 404, "Template introuvable."),
  TEMPLATE_INVALID: define("NOTIFY_TEMPLATE_INVALID", 422, "Le template est invalide ou une variable manque."),
  TEMPLATE_VERSION_NOT_FOUND: define("NOTIFY_TEMPLATE_VERSION_NOT_FOUND", 404, "Version de template introuvable."),
  TEMPLATE_DEPRECATED: define("NOTIFY_TEMPLATE_DEPRECATED", 409, "Cette version de template est dépréciée."),
  TEMPLATE_CONFLICT: define("NOTIFY_TEMPLATE_CONFLICT", 409, "Cette version de template existe déjà."),
  NOTIFICATION_NOT_FOUND: define("NOTIFY_NOTIFICATION_NOT_FOUND", 404, "Notification introuvable."),
  NOTIFICATION_UNDELIVERABLE: define("NOTIFY_NOTIFICATION_UNDELIVERABLE", 409, "Aucun canal autorisé ne permet la livraison."),
  DELIVERY_NOT_FOUND: define("NOTIFY_DELIVERY_NOT_FOUND", 404, "Livraison introuvable."),
  DELIVERY_FAILED: define("NOTIFY_DELIVERY_FAILED", 502, "Toutes les tentatives de livraison ont échoué."),
  PREFERENCE_NOT_FOUND: define("NOTIFY_PREFERENCE_NOT_FOUND", 404, "Préférence introuvable."),
  PREFERENCE_INVALID: define("NOTIFY_PREFERENCE_INVALID", 422, "La préférence est invalide."),
  DIGEST_INVALID: define("NOTIFY_DIGEST_INVALID", 422, "Le digest est invalide."),
  DIGEST_NOT_FOUND: define("NOTIFY_DIGEST_NOT_FOUND", 404, "Digest introuvable."),
  INBOUND_INVALID: define("NOTIFY_INBOUND_INVALID", 422, "Le webhook entrant est invalide."),
  INBOUND_UNSIGNED: define("NOTIFY_INBOUND_UNSIGNED", 401, "La signature du webhook entrant est absente ou invalide."),
  INBOUND_REPLAY: define("NOTIFY_INBOUND_REPLAY", 409, "Ce webhook entrant a déjà été traité."),
  INBOUND_DUPLICATE: define("NOTIFY_INBOUND_DUPLICATE", 409, "Ce message entrant existe déjà."),
  INBOUND_ATTACHMENT_REJECTED: define("NOTIFY_INBOUND_ATTACHMENT_REJECTED", 422, "Une pièce jointe entrante a été rejetée par l'analyse de sécurité."),
  RATE_LIMITED: define("NOTIFY_RATE_LIMITED", 429, "La limite de débit du fournisseur est atteinte."),
  BUDGET_EXCEEDED: define("NOTIFY_BUDGET_EXCEEDED", 429, "Le quota ou le budget est dépassé."),
} as const

export type NotifyErrorCode = (typeof NOTIFY_ERRORS)[keyof typeof NOTIFY_ERRORS]["code"]

export interface NotifyErrorDetails {
  [key: string]: unknown
}

export class NotifyError extends Error {
  readonly code: string
  readonly status: number
  readonly details: NotifyErrorDetails
  readonly docsUrl?: string

  constructor(definition: NotifyErrorDefinition, details: NotifyErrorDetails = {}) {
    const hint = details.hint ? ` ${String(details.hint)}` : ""
    super(`${definition.message}${hint}`)
    this.name = "NotifyError"
    this.code = definition.code
    this.status = definition.status
    this.details = details
    this.docsUrl = definition.docsUrl
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      status: this.status,
      message: this.message,
      details: this.details,
      docsUrl: this.docsUrl,
    }
  }
}

export function isNotifyError(error: unknown): error is NotifyError {
  return error instanceof NotifyError
}

export function toNotifyError(error: unknown): NotifyError {
  if (isNotifyError(error)) return error
  const message = error instanceof Error ? error.message : String(error)
  return new NotifyError(NOTIFY_ERRORS.CONFIG_INVALID, {message})
}
