**English** | [Français](./README.fr.md)

# @raiton/notify — Notifications

> Multi-channel delivery: email, SMS, push, in-app, versioned templates, preferences, digests and inbound webhooks.

**Family**: Application Services & DX  
**Target framework**: Raiton `6.22.0-beta.48`

## Quick start

```bash
bun add @raiton/notify
bunx raiton notify init --channels email,in-app
```

```ts
import {MemoryNotifyAdapter, createNotifyKernel} from "@raiton/notify"

const kernel = await createNotifyKernel(
  {capabilities: ["email", "in-app", "templates"]},
  {adapter: new MemoryNotifyAdapter()},
)

await kernel.templates.create({
  name: "welcome",
  category: "transactional",
  channels: ["email", "in-app"],
  subject: "Welcome {{name}}",
  body: "Hello {{name}}, your account is ready.",
})

const result = await kernel.notifications.send({
  userId: "user-1",
  recipient: "ada@example.com",
  category: "transactional",
  template: "welcome",
  data: {name: "Ada"},
})
// result.status: "sent" | "delivered" | "partial" | "failed" | "undeliverable"
```

## Artifact Bridge

The Bolt is consumed through the Raiton **Artifact Bridge**, the default integration path. Its `package.json` declares:

```json
"raiton": { "artifacts": "./source/artifacts.ts" }
```

The bridge discovers and mounts `NotifyPlugin`, the CQRS handlers, events, HTTP contracts, `NotifyMcpServer`, agent tools, Studio resources and job descriptors. Application code does not call `app.register(new NotifyPlugin())` or wire a surface manually. The programmatic plugin stays available through `@raiton/notify/plugin` for integrations outside the bridge.

## Objective

`@raiton/notify` is the notification layer of the Raiton ecosystem. It owns channels,
versioned templates, user and organisation preferences, digests, in-app inbox, delivery
tracking and signed inbound webhooks. It relies on Raiton queues for sending, `@raiton/auth`
for users and consent, and `@raiton/i18n` for localized content.

It is **not** an email/SMS/push provider, a marketing automation or CRM, a page template
engine, a realtime chat service or a consent engine.

## Capabilities

| Capability | What it provides | Requires | Surfaces |
|---|---|---|---|
| `email` | Email delivery through providers, with templates and fallback. | — | REST, MCP, CLI |
| `sms` | SMS delivery through providers, country routing and opt-out. | — | REST, MCP |
| `push` | Web, iOS and Android push with device tokens. | — | REST, MCP |
| `in-app` | Inbox, read, archive and badge. | — | REST, WebSocket |
| `templates` | Versioned templates, typed variables, preview, test and fallback. | email, sms, push | REST, MCP, CLI |
| `preferences` | Preferences per user, organisation, channel, category, language and quiet hours. | templates | REST, MCP |
| `digests` | Aggregation, send windows, summaries and unsubscribe. | preferences | REST, CLI |
| `inbound` | Signed webhooks, anti-replay, parsing and routing. | templates | REST |

Every capability is independently enableable. A disabled channel mounts no route, command,
MCP tool or consumer.

## Public API

```ts
import {
  createNotifyKernel,
  NotifyRuntime,
  NotifyPlugin,
  MemoryNotifyAdapter,
  NOTIFY_ERRORS,
  NOTIFY_EVENTS,
  NOTIFY_HTTP_CONTRACTS,
  NOTIFY_AGENT_TOOLS,
  NOTIFY_STUDIO_RESOURCES,
  planNotifyJobs,
} from "@raiton/notify"
```

- `NotifyKernel` — configuration, adapter, services, health and lifecycle events.
- `ChannelService` — channels, providers, retries, fallback and provider health.
- `TemplateService` — immutable versions, rendering, preview, deprecation.
- `PreferenceService` — decisions, quiet hours, locale and unsubscribe.
- `NotificationService` — routing, delivery records and status.
- `InboxService` — in-app list, read, archive and badge.
- `DigestService` — aggregation windows and summaries.
- `InboundService` — HMAC verification, anti-replay and routing.
- `MemoryNotifyAdapter` — deterministic, tenant-aware adapter for tests and agents.

## Delivery flow

1. Validate capabilities, channels and template variables.
2. Freeze preferences at send time.
3. Skip channels that are disabled, unsubscribed or in quiet hours (critical priority
   excepted).
4. Attempt the selected provider, then the declared fallback chain.
5. Record one delivery per attempt and expose status through REST, MCP, Studio and the CLI.
6. Update status from signed delivery, bounce, complaint and unsubscribe webhooks.

## Contracts and surfaces

- **REST** — schema-first contracts with method, path and scopes, plus `NotifyController`
  guarded by Raiton authentication and scopes.
- **GraphQL** — optional resolvers and field metadata delegating to the same handlers and guards.
- **MCP** — `notify.send`, `notify.templates`, `notify.status`, `notify.preferences`,
  `notify.preferences.unsubscribe`, `notify.inbox`.
- **CLI** — `raiton notify init|doctor|capabilities|send|template|preferences|inbox|digest|inbound|privacy|generate`.
- **CQRS** — one command/query per action, reused by every surface.
- **Persistence** — ORM-agnostic `NotifyAdapter`, memory adapter and SQL/adapter generator.
- **Events** — typed lifecycle events with UTC timestamp, actor and tenant envelope.

## Configuration

`raiton-notify.config.json` (or the `notify` key of `raiton.config.*`) is validated at startup.

- `defaultLocale: "fr"`, `defaultChannels: ["email", "in-app"]`
- `templates.strict: true`
- `retry.attempts: 3`, `retry.backoffMs: 1000`, `retry.timeoutMs: 30000`
- `inbound.requireSignature: true` and `inbound.secretEnv: "INBOUND_WEBHOOK_SECRET"`
- `quietHours: 22:00–08:00 UTC`, critical priority excepted
- `retention`: `notificationsDays: 365`, `deliveriesDays: 180`, `inboundDays: 180`
- `privacy.classifiedFields: ["Notification.recipient"]`
- `observability.enabled: false` (zero hook cost when disabled)

A missing inbound secret fails closed when the `inbound` capability is enabled.

## Error model

Every public error exposes a stable code, a French default message, an HTTP status and a
documentation link. See [docs/errors.md](./docs/errors.md). Examples:

- `NOTIFY_TEMPLATE_INVALID` — a template variable is missing in strict mode.
- `NOTIFY_TEMPLATE_DEPRECATED` — a deprecated version is blocked by configuration.
- `NOTIFY_NOTIFICATION_UNDELIVERABLE` — no authorized channel remains.
- `NOTIFY_INBOUND_UNSIGNED` — the webhook signature or timestamp is invalid.
- `NOTIFY_INBOUND_REPLAY` — the webhook event id was already processed.

## Implementation delivered

- Validated configuration, fail-closed adapter operation checks, duplicate package detection,
  idempotent hot-reload mounts, secret checks, kernel and plugin.
- Capability gating shared by REST, GraphQL, MCP, CQRS, CLI, Studio and jobs.
- Multi-tenant fail-closed enforcement with server-resolved tenants.
- Channel and provider registry with retries, backoff, timeout, quotas, fallback and health.
- Immutable template versions, rendering, preview, deprecation and sunset.
- Preference decisions with user/organisation precedence, quiet hours, locale and
  unsubscribe proof.
- Multi-channel delivery, frozen preferences, locale negotiation, delivery records, status
  transitions, bounce/complaint events and recipient suppression.
- In-app inbox with read, archive, badge and optional realtime hook.
- Digests with windows, organization time zone trace, deduplication and unsubscribe cancellation.
- Signed inbound webhooks with HMAC, timestamp tolerance, per-tenant anti-replay, attachment
  scanning hooks and routing.
- Privacy governance: DSR export/erase, retention runs with proof, vault protect/unprotect hooks
  with blind indexes and opt-in observability metrics.
- CQRS, guarded REST controller, GraphQL resolvers, MCP, agent tools, Studio resources and job
  descriptors.
- Canonical persistence model, SQL generation and ORM adapter skeleton.
- CLI with human and JSON output, stable exit codes and confirmation on destructive commands.
- Deterministic tests and a versioned contract snapshot.

## Tests

```bash
bun install
bun run typecheck
bun test tests
```

## Deployment modes

- **Single tenant** — default; preferences and templates are global.
- **Multi-tenant** — server-resolved tenant; preferences, templates and inbox are isolated.
- **Memory** — deterministic providers for tests and agent evaluations.
- **Provider adapters** — SMTP/API email, SMS, push and in-app providers are injected through
  `NotificationProvider`.

## Principles

- Fail closed on invalid configuration, missing secrets, unsigned webhooks and unverified
  templates.
- Never send against a preference, unsubscribe or quiet-hour decision.
- One handler per action across REST, GraphQL, MCP, CLI and Studio.
- No secret or raw personal data in logs, events, errors, fixtures or snapshots.

## License

MIT © Protorians
