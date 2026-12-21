**English** | [Français](./security.fr.md)

# Security — @raiton/notify

## Tenancy and authorization

- In multi-tenant mode, the tenant is always resolved server-side and a missing tenant is refused.
- Notification, delivery, preference, template, digest, inbox and inbound reads never cross tenants.
- A missing, foreign or unknown tenant returns the same refusal and never reveals existence.
- REST controllers and GraphQL resolvers enforce Raiton authentication guards and module scopes
  before delegating to the same CQRS handlers as MCP and the CLI.

## Preferences and consent

- Preferences are frozen when a send starts; a later change does not alter an in-flight send.
- An unsubscribe is recorded with proof and blocks future sends for the category.
- Quiet hours exclude non-critical email, SMS and push; in-app and critical messages remain
  allowed.
- Missing or disabled channels are skipped, never forced.

## Webhooks

- Inbound webhooks require an HMAC-SHA256 signature over `timestamp.raw`.
- The timestamp must fall inside `inbound.toleranceSeconds`.
- Event ids are required for signed webhooks and checked for replay per tenant before processing.
- A missing secret fails closed when `inbound.requireSignature` is true.
- Inbound attachments are scanned through the optional storage hook before processing and the
  webhook is rejected if no scanner is configured.
- Bounce, complaint and unsubscribe events update delivery or preference state with an audit
  trail; permanent bounces suppress the recipient per channel.

## Templates

- Variables are substituted textually; no user value is evaluated as code.
- Strict mode rejects missing variables instead of sending an empty string.
- Deprecated versions are refused when `templates.allowDeprecated` is false.
- Published versions are immutable; changes create a new version.

## Secrets and personal data

- Provider tokens and webhook secrets are never stored in templates, fixtures or logs.
- Reference secrets through `@raiton/vault`. Classified fields (`privacy.classifiedFields`)
  are protected at rest through the `protect`/`unprotect` hooks and expose declared blind indexes.
- Contact information and notification payloads are classified and retained through
  `@raiton/compliance` hooks: DSR export/erase and retention runs produce audit proof.
- Observability metrics are opt-in (`observability.enabled`) and never include tokens or raw
  personal data.
- Logs, events, errors and snapshots never contain tokens, cookies or raw personal data.

## Provider failures

- A failing provider is retried according to `retry.attempts`.
- The declared fallback chain is attempted only for authorized channels.
- Provider error rate and status are exposed through health and Studio.
- Retries use `retry.timeoutMs` per attempt and `retry.backoffMs` between attempts.
- Channel quotas (`perMinute`, `perDay`) refuse sends explicitly and are reported by diagnosis.
