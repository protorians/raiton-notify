/**
 * Canonical persistence model of @raiton/notify.
 *
 * The core never imports an ORM. Generated adapters map these entities to the
 * host project's database through the NotifyAdapter contract.
 */

export type ColumnType = "uuid" | "text" | "integer" | "real" | "json" | "timestamp" | "boolean"

export interface ColumnDefinition {
  name: string
  type: ColumnType
  nullable?: boolean
  primary?: boolean
  indexed?: boolean
  unique?: boolean
}

export interface EntityDefinition {
  entity: string
  table: string
  description: string
  columns: ColumnDefinition[]
  indexes?: string[][]
}

const base: ColumnDefinition[] = [
  {name: "id", type: "uuid", primary: true},
  {name: "created_at", type: "timestamp"},
  {name: "updated_at", type: "timestamp"},
]

const tenant: ColumnDefinition = {name: "tenant_id", type: "text", nullable: true, indexed: true}

export const CANONICAL_ENTITIES: EntityDefinition[] = [
  {
    entity: "Channel",
    table: "notify_channels",
    description: "Canal activé, fournisseur, limites et politique de fallback.",
    columns: [
      ...base,
      tenant,
      {name: "type", type: "text", indexed: true},
      {name: "provider", type: "text"},
      {name: "enabled", type: "boolean", indexed: true},
      {name: "fallback", type: "json"},
      {name: "limits", type: "json", nullable: true},
    ],
  },
  {
    entity: "ProviderRecord",
    table: "notify_providers",
    description: "Adaptateur fournisseur, statut, rate et erreurs.",
    columns: [
      ...base,
      tenant,
      {name: "name", type: "text", unique: true, indexed: true},
      {name: "channel", type: "text", indexed: true},
      {name: "status", type: "text", indexed: true},
      {name: "rate", type: "integer"},
      {name: "errors", type: "integer"},
      {name: "last_error", type: "text", nullable: true},
    ],
  },
  {
    entity: "Template",
    table: "notify_templates",
    description: "Template nommé, catégorie, canaux, variables et version courante.",
    columns: [
      ...base,
      tenant,
      {name: "name", type: "text", indexed: true},
      {name: "category", type: "text", indexed: true},
      {name: "channels", type: "json"},
      {name: "variables", type: "json"},
      {name: "current_version", type: "text"},
    ],
    indexes: [["tenant_id", "name"]],
  },
  {
    entity: "TemplateVersion",
    table: "notify_template_versions",
    description: "Version immuable d'un template, contenu, statut et dépréciation.",
    columns: [
      ...base,
      {name: "template_id", type: "uuid", indexed: true},
      tenant,
      {name: "version", type: "text", indexed: true},
      {name: "subject", type: "text", nullable: true},
      {name: "body", type: "text"},
      {name: "format", type: "text"},
      {name: "locale", type: "text", nullable: true, indexed: true},
      {name: "status", type: "text", indexed: true},
      {name: "variables", type: "json"},
      {name: "activated_at", type: "timestamp", nullable: true},
      {name: "deprecated_at", type: "timestamp", nullable: true},
      {name: "sunset_at", type: "timestamp", nullable: true},
      {name: "updated_at", type: "timestamp"},
    ],
    indexes: [["template_id", "version"]],
  },
  {
    entity: "Notification",
    table: "notify_notifications",
    description: "Notification demandée, destinataire, catégorie, priorité et statut.",
    columns: [
      ...base,
      tenant,
      {name: "organization_id", type: "text", nullable: true, indexed: true},
      {name: "user_id", type: "text", indexed: true},
      {name: "recipient", type: "text"},
      {name: "recipient_blind_index", type: "text", nullable: true, indexed: true},
      {name: "blind_indexes", type: "json", nullable: true},
      {name: "category", type: "text", indexed: true},
      {name: "priority", type: "text"},
      {name: "channels", type: "json"},
      {name: "locale", type: "text"},
      {name: "data", type: "json"},
      {name: "template_name", type: "text", nullable: true},
      {name: "template_version", type: "text", nullable: true},
      {name: "status", type: "text", indexed: true},
      {name: "frozen_preferences", type: "json", nullable: true},
      {name: "read_at", type: "timestamp", nullable: true, indexed: true},
      {name: "archived_at", type: "timestamp", nullable: true, indexed: true},
    ],
    indexes: [["tenant_id", "user_id", "status"]],
  },
  {
    entity: "Delivery",
    table: "notify_deliveries",
    description: "Tentative de livraison par canal, fournisseur, statut et accusé.",
    columns: [
      ...base,
      tenant,
      {name: "notification_id", type: "uuid", indexed: true},
      {name: "channel", type: "text", indexed: true},
      {name: "provider", type: "text"},
      {name: "status", type: "text", indexed: true},
      {name: "attempt", type: "integer"},
      {name: "error", type: "text", nullable: true},
      {name: "external_id", type: "text", nullable: true, indexed: true},
      {name: "cost", type: "real", nullable: true},
    ],
    indexes: [["notification_id", "channel"]],
  },
  {
    entity: "Preference",
    table: "notify_preferences",
    description: "Préférence de canal et de catégorie pour un utilisateur ou une organisation.",
    columns: [
      ...base,
      tenant,
      {name: "user_id", type: "text", indexed: true},
      {name: "organization_id", type: "text", nullable: true, indexed: true},
      {name: "channel", type: "text", indexed: true},
      {name: "category", type: "text", indexed: true},
      {name: "enabled", type: "boolean", indexed: true},
      {name: "locale", type: "text", nullable: true},
      {name: "quiet_hours", type: "json", nullable: true},
    ],
    indexes: [["user_id", "channel", "category"]],
  },
  {
    entity: "Digest",
    table: "notify_digests",
    description: "Agrégation planifiée, fenêtre, contenu, destinataire et statut.",
    columns: [
      ...base,
      tenant,
      {name: "organization_id", type: "text", nullable: true, indexed: true},
      {name: "user_id", type: "text", indexed: true},
      {name: "category", type: "text", indexed: true},
      {name: "time_zone", type: "text", nullable: true},
      {name: "locale", type: "text", nullable: true},
      {name: "window_start", type: "timestamp", indexed: true},
      {name: "window_end", type: "timestamp", indexed: true},
      {name: "status", type: "text", indexed: true},
      {name: "notification_ids", type: "json"},
      {name: "summary", type: "text", nullable: true},
      {name: "sent_at", type: "timestamp", nullable: true},
    ],
  },
  {
    entity: "Subscription",
    table: "notify_subscriptions",
    description: "Abonnement à une catégorie ou un sujet, avec opt-in, opt-out et preuve.",
    columns: [
      ...base,
      tenant,
      {name: "user_id", type: "text", indexed: true},
      {name: "category", type: "text", indexed: true},
      {name: "topic", type: "text", nullable: true},
      {name: "status", type: "text", indexed: true},
      {name: "proof", type: "text", nullable: true},
    ],
  },
  {
    entity: "RecipientSuppression",
    table: "notify_suppressions",
    description: "Destinataire supprimé après rebond permanent ou plainte.",
    columns: [
      ...base,
      tenant,
      {name: "channel", type: "text", indexed: true},
      {name: "recipient", type: "text", indexed: true},
      {name: "reason", type: "text"},
      {name: "permanent", type: "boolean", indexed: true},
    ],
    indexes: [["tenant_id", "channel", "recipient"]],
  },
  {
    entity: "InboundMessage",
    table: "notify_inbound",
    description: "Message entrant, source, signature, contenu, routage et statut.",
    columns: [
      ...base,
      tenant,
      {name: "source", type: "text", indexed: true},
      {name: "category", type: "text", indexed: true},
      {name: "signature_valid", type: "boolean"},
      {name: "payload", type: "json"},
      {name: "blind_indexes", type: "json", nullable: true},
      {name: "attachments", type: "json", nullable: true},
      {name: "status", type: "text", indexed: true},
      {name: "received_at", type: "timestamp", indexed: true},
      {name: "processed_at", type: "timestamp", nullable: true},
    ],
  },
  {
    entity: "NotifyAuditEntry",
    table: "notify_audit",
    description: "Journal append-only des actions du module.",
    columns: [
      ...base,
      tenant,
      {name: "action", type: "text", indexed: true},
      {name: "actor_id", type: "text", nullable: true, indexed: true},
      {name: "correlation_id", type: "text", nullable: true},
      {name: "resource", type: "text"},
      {name: "resource_id", type: "text", nullable: true, indexed: true},
      {name: "outcome", type: "text"},
      {name: "detail", type: "json", nullable: true},
    ],
  },
]
