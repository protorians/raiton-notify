**English** | [Français](./errors.fr.md)

# Error catalogue — @raiton/notify

Every error has a stable code, an HTTP status, a French default message and a documentation
anchor. Codes never reveal whether a record or tenant exists.

| Code | Status | Meaning | Remediation |
|---|---|---|---|
| `NOTIFY_CONFIG_INVALID` | 500 | Configuration is invalid. | Fix the reported field; run `raiton notify doctor`. |
| `NOTIFY_CONTRACT_INCOMPATIBLE` | 500 | Config or contract version is incompatible. | Follow `docs/migration.md`. |
| `NOTIFY_CAPABILITY_UNKNOWN` | 500 | Unknown capability. | Use an id, code or alias from `CAPABILITIES`. |
| `NOTIFY_CAPABILITY_DEPENDENCY` | 500 | A capability dependency is missing. | Enable the required capability. |
| `NOTIFY_CAPABILITY_DISABLED` | 403 | Capability is disabled. | Enable it in configuration. |
| `NOTIFY_SECRET_MISSING` | 500 | A required secret is absent. | Set the inbound secret or reference it through `@raiton/vault`. |
| `NOTIFY_ADAPTER_MISSING` | 500 | No persistence adapter. | Provide `MemoryNotifyAdapter` or a generated adapter. |
| `NOTIFY_ADAPTER_INCOMPLETE` | 500 | Adapter misses enabled capabilities or named operations. | Implement the operations listed in `details.missing`. |
| `NOTIFY_DUPLICATE_PACKAGE` | 500 | Two physical copies of the module are loaded. | Deduplicate `@raiton/notify` in the dependency graph. |
| `NOTIFY_TENANT_REQUIRED` | 403 | Tenant is required. | Resolve the tenant server-side. |
| `NOTIFY_TENANT_FORBIDDEN` | 403 | Cross-tenant access refused. | Query with the effective tenant. |
| `NOTIFY_CHANNEL_UNKNOWN` | 422 | Unknown channel. | Use `email`, `sms`, `push` or `in-app`. |
| `NOTIFY_CHANNEL_DISABLED` | 403 | Channel is disabled. | Enable the channel or choose another one. |
| `NOTIFY_PROVIDER_MISSING` | 500 | No provider for the channel. | Register a `NotificationProvider`. |
| `NOTIFY_PROVIDER_UNAVAILABLE` | 503 | Provider is disabled or unavailable. | Inspect provider health; retry or fallback. |
| `NOTIFY_TEMPLATE_NOT_FOUND` | 404 | Template is unknown. | Create the template or pass `data.body`. |
| `NOTIFY_TEMPLATE_INVALID` | 422 | Template is invalid or a variable is missing. | Fix the content or provide variables. |
| `NOTIFY_TEMPLATE_VERSION_NOT_FOUND` | 404 | Template version is unknown. | Use a version returned by `listVersions`. |
| `NOTIFY_TEMPLATE_DEPRECATED` | 409 | Version is deprecated and blocked. | Migrate or enable `templates.allowDeprecated`. |
| `NOTIFY_TEMPLATE_CONFLICT` | 409 | Template or version already exists. | Choose another name or version. |
| `NOTIFY_NOTIFICATION_NOT_FOUND` | 404 | Notification is unknown. | Check the notification id and tenant. |
| `NOTIFY_NOTIFICATION_UNDELIVERABLE` | 409 | No channel remains authorized. | Inspect preferences, consent and quiet hours. |
| `NOTIFY_DELIVERY_NOT_FOUND` | 404 | Delivery is unknown. | Check delivery or notification id. |
| `NOTIFY_DELIVERY_FAILED` | 502 | All delivery attempts failed. | Inspect provider errors and fallback. |
| `NOTIFY_PREFERENCE_NOT_FOUND` | 404 | Preference is unknown. | Check the preference id. |
| `NOTIFY_PREFERENCE_INVALID` | 422 | Preference is invalid. | Fix channel, category, locale or quiet hours. |
| `NOTIFY_DIGEST_INVALID` | 422 | Digest input or window is invalid. | Fix user, category or window. |
| `NOTIFY_DIGEST_NOT_FOUND` | 404 | Digest is unknown. | Check the digest id. |
| `NOTIFY_INBOUND_INVALID` | 422 | Inbound payload is invalid. | Provide a source and payload. |
| `NOTIFY_INBOUND_UNSIGNED` | 401 | Signature or timestamp is invalid. | Sign `timestamp.raw` with HMAC-SHA256. |
| `NOTIFY_INBOUND_REPLAY` | 409 | Event id was already processed. | Treat as duplicate and stop. |
| `NOTIFY_INBOUND_DUPLICATE` | 409 | Inbound message already exists. | Treat as duplicate and stop. |
| `NOTIFY_INBOUND_ATTACHMENT_REJECTED` | 422 | Inbound attachment failed scanning or storage. | Configure `scanAttachment`/`storeAttachment` hooks and reject malicious files. |
| `NOTIFY_RATE_LIMITED` | 429 | Provider rate limit reached. | Retry later or activate fallback. |
| `NOTIFY_BUDGET_EXCEEDED` | 429 | Quota or budget exceeded. | Inspect the reported dimension. |
