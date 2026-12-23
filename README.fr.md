[English](./README.md) | **Français**

# @raiton/notify — Notifications

> Livraison multicanal : email, SMS, push, in-app, templates versionnés, préférences, digests et webhooks entrants.

**Famille** : Application Services & DX  
**Framework cible** : Raiton `6.23.2-beta.51`

## Démarrage rapide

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
  subject: "Bienvenue {{name}}",
  body: "Bonjour {{name}}, votre compte est prêt.",
})

const result = await kernel.notifications.send({
  userId: "user-1",
  recipient: "ada@example.com",
  category: "transactional",
  template: "welcome",
  data: {name: "Ada"},
})
// result.status : "sent" | "delivered" | "partial" | "failed" | "undeliverable"
```

## Artifact Bridge

Le Bolt se consomme via l'**Artifact Bridge** Raiton, chemin d'intégration par défaut. Son `package.json` déclare :

```json
"raiton": { "artifacts": "./source/artifacts.ts" }
```

Le bridge découvre et monte `NotifyPlugin`, les handlers CQRS, les événements, les contrats HTTP, `NotifyMcpServer`, les outils d'agents, les ressources Studio et les descripteurs de jobs. Le code applicatif n'appelle pas `app.register(new NotifyPlugin())` et ne câble aucune surface à la main. Le plugin programmatique reste disponible via `@raiton/notify/plugin` pour les intégrations hors bridge.

## Objectif

`@raiton/notify` est la couche de notification de l'écosystème Raiton. Il porte les canaux,
les templates versionnés, les préférences utilisateur et organisation, les digests, la boîte
in-app, le suivi de livraison et les webhooks entrants signés. Il s'appuie sur les files Raiton
pour les envois, sur `@raiton/auth` pour les utilisateurs et consentements, et sur
`@raiton/i18n` pour les contenus localisés.

Ce n'est **pas** un fournisseur email/SMS/push, un outil de marketing automation ou un CRM, un
moteur de templates de pages web, un service de chat temps réel ou un moteur de consentement.

## Capacités

| Capacité | Ce qu'elle apporte | Dépend de | Surfaces |
|---|---|---|---|
| `email` | Envoi email via fournisseurs, avec templates et fallback. | — | REST, MCP, CLI |
| `sms` | Envoi SMS via fournisseurs, routage par pays et opt-out. | — | REST, MCP |
| `push` | Notifications push web, iOS et Android avec jetons d'appareil. | — | REST, MCP |
| `in-app` | Boîte de notifications, lecture, archivage et badge. | — | REST, WebSocket |
| `templates` | Templates versionnés, variables typées, aperçu, test et fallback. | email, sms, push | REST, MCP, CLI |
| `preferences` | Préférences par utilisateur, organisation, canal, catégorie, langue et plage horaire. | templates | REST, MCP |
| `digests` | Agrégation, fenêtres d'envoi, résumés et désabonnement. | preferences | REST, CLI |
| `inbound` | Webhooks signés, anti-rejeu, parsing et routage. | templates | REST |

Chaque capacité peut être activée ou désactivée indépendamment. Un canal désactivé ne monte
aucune route, commande, outil MCP ni consommateur.

## API publique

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

- `NotifyKernel` — configuration, adaptateur, services, diagnostic et événements.
- `ChannelService` — canaux, fournisseurs, retries, fallback et santé fournisseur.
- `TemplateService` — versions immuables, rendu, aperçu, dépréciation.
- `PreferenceService` — décisions, plages horaires, locale et désabonnement.
- `NotificationService` — routage, livraisons et statut.
- `InboxService` — liste in-app, lecture, archivage et badge.
- `DigestService` — fenêtres d'agrégation et résumés.
- `InboundService` — vérification HMAC, anti-rejeu et routage.
- `MemoryNotifyAdapter` — adaptateur déterministe et tenant-aware pour tests et agents.

## Flux de livraison

1. Valider les capacités, les canaux et les variables du template.
2. Figer les préférences au moment de l'envoi.
3. Ignorer les canaux désactivés, désabonnés ou en plage horaire calme (priorité critique
   exceptée).
4. Tenter le fournisseur choisi, puis la chaîne de fallback déclarée.
5. Enregistrer une livraison par tentative et exposer le statut via REST, MCP, Studio et CLI.
6. Mettre à jour le statut depuis les webhooks signés de livraison, rebond, plainte et
   désabonnement.

## Contrats et surfaces

- **REST** — contrats schema-first avec méthode, chemin et scopes, et `NotifyController`
  protégé par l'authentification Raiton et les scopes.
- **GraphQL** — résolveurs et métadonnées optionnels déléguant aux mêmes handlers et gardes.
- **MCP** — `notify.send`, `notify.templates`, `notify.status`, `notify.preferences`,
  `notify.preferences.unsubscribe`, `notify.inbox`.
- **CLI** — `raiton notify init|doctor|capabilities|send|template|preferences|inbox|digest|inbound|privacy|generate`.
- **CQRS** — une commande/requête par action, réutilisée par toutes les surfaces.
- **Persistance** — contrat `NotifyAdapter` ORM-agnostique, adaptateur mémoire et générateur.
- **Événements** — événements typés avec horodatage UTC, acteur et tenant.

## Configuration

`raiton-notify.config.json` (ou la clé `notify` de `raiton.config.*`) est validé au démarrage.

- `defaultLocale: "fr"`, `defaultChannels: ["email", "in-app"]`
- `templates.strict: true`
- `retry.attempts: 3`, `retry.backoffMs: 1000`, `retry.timeoutMs: 30000`
- `inbound.requireSignature: true` et `inbound.secretEnv: "INBOUND_WEBHOOK_SECRET"`
- `quietHours: 22:00–08:00 UTC`, priorité critique exceptée
- `retention` : `notificationsDays: 365`, `deliveriesDays: 180`, `inboundDays: 180`
- `privacy.classifiedFields: ["Notification.recipient"]`
- `observability.enabled: false` (coût nul des hooks lorsqu'il est désactivé)

Un secret de webhook entrant absents fait échouer le démarrage lorsque la capacité `inbound`
est active.

## Modèle d'erreur

Chaque erreur publique expose un code stable, un message français par défaut, un statut HTTP
et un lien de documentation. Voir [docs/errors.fr.md](./docs/errors.fr.md). Exemples :

- `NOTIFY_TEMPLATE_INVALID` — une variable de template manque en mode strict.
- `NOTIFY_TEMPLATE_DEPRECATED` — une version dépréciée est bloquée par la configuration.
- `NOTIFY_NOTIFICATION_UNDELIVERABLE` — aucun canal autorisé ne subsiste.
- `NOTIFY_INBOUND_UNSIGNED` — la signature ou le timestamp du webhook est invalide.
- `NOTIFY_INBOUND_REPLAY` — l'identifiant d'événement a déjà été traité.

## Implémentation livrée

- Configuration validée, contrôle fail-closed des opérations d'adaptateur, détection de copies
  multiples, montages idempotents au rechargement, secrets, kernel et plugin.
- Gating de capacités partagé par REST, GraphQL, MCP, CQRS, CLI, Studio et jobs.
- Isolation multi-tenant fail-closed avec tenant résolu côté serveur.
- Registre de canaux et fournisseurs avec retries, backoff, timeout, quotas, fallback et santé.
- Versions de templates immuables, rendu, aperçu, dépréciation et date de retrait.
- Décisions de préférences avec priorité utilisateur/organisation, plages horaires, locale et
  preuve de désabonnement.
- Livraison multicanal, préférences figées, négociation de locale, livraisons, transitions de
  statut, événements rebond/plainte et suppression des destinataires.
- Boîte in-app avec lecture, archivage, badge et hook temps réel optionnel.
- Digests avec fenêtres, fuseau horaire d'organisation tracé, déduplication et annulation au
  désabonnement.
- Webhooks entrants signés avec HMAC, tolérance de timestamp, anti-rejeu par tenant, hooks de
  scan des pièces jointes et routage.
- Gouvernance vie privée : export/effacement DSR, exécutions de rétention avec preuve, hooks
  vault protect/unprotect avec index aveugles et métriques d'observabilité opt-in.
- CQRS, contrôleur REST protégé, résolveurs GraphQL, MCP, outils d'agents, ressources Studio et
  descripteurs de jobs.
- Modèle de persistance canonique, génération SQL et squelette d'adaptateur ORM.
- CLI avec sortie lisible et JSON, codes de sortie stables et confirmation des opérations destructrices.
- Tests déterministes et snapshot versionné des contrats.

## Tests

```bash
bun install
bun run typecheck
bun test tests
```

## Modes de déploiement

- **Mono-tenant** — par défaut ; préférences et templates sont globaux.
- **Multi-tenant** — tenant résolu côté serveur ; préférences, templates et boîte in-app isolés.
- **Mémoire** — fournisseurs déterministes pour les tests et évaluations d'agents.
- **Adaptateurs fournisseurs** — email SMTP/API, SMS, push et in-app injectés via
  `NotificationProvider`.

## Principes

- Fail closed sur une configuration invalide, un secret absent, un webhook non signé et un
  template non vérifié.
- Ne jamais envoyer contre une préférence, un désabonnement ou une plage horaire.
- Un handler par action pour REST, GraphQL, MCP, CLI et Studio.
- Aucun secret ni donnée personnelle brute dans les logs, événements, erreurs, fixtures ou
  snapshots.

## Licence

MIT © Protorians
