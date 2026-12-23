# Changelog

All notable changes to `@raiton/notify` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses SemVer.

## 0.1.0-beta.4 — 2026-12-23

### Added

- Decorated mountable artifacts (controllers, CQRS handlers, GraphQL resolvers, MCP servers, schedulers and queue processors) with `@Hookable()` so host applications can observe them with `@HookFor` hooks, plus `tests/hookable.test.ts`.

### Changed

- Raised the Raiton target framework range to `6.23.2-beta.51` across the manifest, configuration and documentation.
- Aligned bilingual documentation with English as the default version.

## [0.1.0-beta.3] — 2026-12-21

### Added

- Shared capability gating for REST, GraphQL, MCP, CQRS, CLI, Studio and job descriptors, plus
  guarded `NotifyController` and optional GraphQL resolvers.
- Fail-closed multi-tenant enforcement, adapter operation validation, duplicate package
  detection and idempotent hot-reload mounts.
- Retry backoff and provider timeout, channel quotas with health diagnostics, migration
  pending detection and contract-version compatibility checks.
- Locale negotiation, organization locale/time-zone defaults, frozen preference audit trail and
  digest deduplication/unsubscribe cancellation.
- Bounce/complaint events, recipient suppression, inbound attachment scanning/storage hooks and
  per-tenant anti-replay.
- Privacy governance: DSR export/erase, retention runs with proof, vault protect/unprotect hooks
  with blind indexes and opt-in observability metrics.
- CLI `privacy` command and confirmation requirement for destructive operations.

### Changed

- Adapter contract adds suppression and deletion operations; regenerate persistence skeletons.
- Health checks now cover quotas, disabled providers and pending migrations without applying
  them automatically.

## [0.1.0-beta.2] — 2026-12-17

### Changed

- Raised the Raiton target framework range to `^6.22.0-beta.48` across the manifest,
  configuration and documentation.

## [0.1.0-beta.1] — 2026-12-04

### Added

- Capability foundation: validated configuration, fail-closed adapter and secret checks,
  kernel runtime, plugin, health report and lifecycle events.
- Channels and providers for email, SMS, push and in-app with retries, fallback and provider
  health.
- Immutable versioned templates with rendering, preview, test, deprecation and sunset.
- Preference decisions with user/organisation precedence, quiet hours, locale and unsubscribe
  proof.
- Multi-channel delivery with delivery records, status transitions and delivery webhooks.
- In-app inbox with read, archive and badge.
- Digests with windows, aggregation and idempotent run.
- Signed inbound webhooks with HMAC-SHA256, timestamp tolerance, anti-replay and routing.
- CQRS handlers, REST contracts, MCP tools, agent tools, Studio resources, GraphQL metadata
  and queue job descriptors.
- Canonical persistence model, SQL generation and ORM adapter generator.
- CLI commands: `init`, `doctor`, `capabilities`, `send`, `template`, `preferences`, `inbox`,
  `digest`, `inbound`, `generate`.
- Bilingual documentation and deterministic tests with a contract snapshot.
