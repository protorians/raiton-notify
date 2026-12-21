[English](./security.md) | **Français**

# Sécurité — @raiton/notify

## Multi-tenant et autorisation

- En mode multi-tenant, le tenant est toujours résolu côté serveur et un tenant absent est refusé.
- Les lectures de notification, livraison, préférence, template, digest, boîte in-app et inbound
  ne traversent jamais les tenants.
- Un tenant absent, étranger ou inconnu produit le même refus sans révéler son existence.
- Les contrôleurs REST et résolveurs GraphQL appliquent les gardes d'authentification Raiton et
  les scopes du module avant de déléguer aux mêmes handlers CQRS que MCP et la CLI.

## Préférences et consentement

- Les préférences sont figées au début de l'envoi ; une modification ultérieure n'altère pas
  un envoi en cours.
- Un désabonnement est enregistré avec preuve et bloque les envois futurs de la catégorie.
- Les plages horaires excluent les emails, SMS et push non critiques ; l'in-app et les messages
  critiques restent autorisés.
- Les canaux absents ou désactivés sont ignorés, jamais forcés.

## Webhooks

- Les webhooks entrants exigent une signature HMAC-SHA256 sur `timestamp.raw`.
- Le timestamp doit tomber dans `inbound.toleranceSeconds`.
- Les identifiants d'événement sont requis pour les webhooks signés et contrôlés contre le rejeu
  par tenant avant traitement.
- Un secret absent fait échouer le démarrage lorsque `inbound.requireSignature` est vrai.
- Les pièces jointes entrantes sont analysées via le hook de stockage optionnel avant traitement
  et le webhook est rejeté si aucun scanner n'est configuré.
- Les événements de rebond, plainte et désabonnement mettent à jour la livraison ou la
  préférence avec une piste d'audit ; un rebond permanent supprime le destinataire par canal.

## Templates

- Les variables sont substituées textuellement ; aucune valeur utilisateur n'est évaluée comme
  du code.
- Le mode strict rejette une variable manquante au lieu d'envoyer une chaîne vide.
- Les versions dépréciées sont refusées lorsque `templates.allowDeprecated` est faux.
- Les versions publiées sont immuables ; toute modification crée une nouvelle version.

## Secrets et données personnelles

- Les jetons fournisseurs et secrets de webhook ne sont jamais stockés dans les templates, les
  fixtures ou les logs.
- Référencez les secrets via `@raiton/vault`. Les champs classifiés
  (`privacy.classifiedFields`) sont protégés au repos via les hooks `protect`/`unprotect` et
  exposent les index aveugles déclarés.
- Les coordonnées et payloads de notification sont classifiés et retenus via les hooks
  `@raiton/compliance` : export/effacement DSR et rétention produisent une preuve d'audit.
- Les métriques d'observabilité sont opt-in (`observability.enabled`) et n'incluent jamais de
  jeton ni de donnée personnelle brute.
- Les logs, événements, erreurs et snapshots ne contiennent jamais de jeton, cookie ou donnée
  personnelle brute.

## Pannes fournisseur

- Un fournisseur en échec est réessayé selon `retry.attempts`.
- La chaîne de fallback n'est tentée que pour des canaux autorisés.
- Le taux d'erreur et le statut sont exposés via le diagnostic et Studio.
- Les tentatives utilisent `retry.timeoutMs` par essai et `retry.backoffMs` entre les essais.
- Les quotas de canal (`perMinute`, `perDay`) refusent explicitement les envois et sont signalés
  par le diagnostic.
