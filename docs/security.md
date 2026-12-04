**English** | [Français](./security.fr.md)

# Security — @raiton/notify

## Tenancy and authorization

- In multi-tenant mode, the tenant is always resolved server-side.
- Notification, delivery, preference, digest and inbound reads never cross tenants.
- A foreign or unknown tenant returns the same refusal and never reveals existence.

## Preferences and consent

- Preferences are frozen when a send starts; a later change does not alter an in-flight send.
- An unsubscribe is recorded with proof and blocks future sends for the category.
- Quiet hours exclude non-critical email, SMS and push; in-app and critical messages remain
  allowed.
- Missing or disabled channels are skipped, never forced.

## Webhooks

- Inbound webhooks require an HMAC-SHA256 signature over `timestamp.raw`.
- The timestamp must fall inside `inbound.toleranceSeconds`.
- Event ids are checked for replay before processing.
- A missing secret fails closed when `inbound.requireSignature` is true.
- Bounce, complaint and unsubscribe events update delivery or preference state with an audit
  trail.

## Templates

- Variables are substituted textually; no user value is evaluated as code.
- Strict mode rejects missing variables instead of sending an empty string.
- Deprecated versions are refused when `templates.allowDeprecated` is false.
- Published versions are immutable; changes create a new version.

## Secrets and personal data

- Provider tokens and webhook secrets are never stored in templates, fixtures or logs.
- Reference secrets through `@raiton/vault`.
- Contact information and notification payloads are classified and retained through
  `@raiton/compliance` when enabled.
- Logs, events, errors and snapshots never contain tokens, cookies or raw personal data.

## Provider failures

- A failing provider is retried according to `retry.attempts`.
- The declared fallback chain is attempted only for authorized channels.
- Provider error rate and status are exposed through health and Studio.
