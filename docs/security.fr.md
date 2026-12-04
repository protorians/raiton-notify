[English](./security.md) | **Français**

# Sécurité — @raiton/notify

## Multi-tenant et autorisation

- En mode multi-tenant, le tenant est toujours résolu côté serveur.
- Les lectures de notification, livraison, préférence, digest et inbound ne traversent jamais
  les tenants.
- Un tenant étranger ou inconnu produit le même refus sans révéler son existence.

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
- Les identifiants d'événement sont contrôlés contre le rejeu avant traitement.
- Un secret absent fait échouer le démarrage lorsque `inbound.requireSignature` est vrai.
- Les événements de rebond, plainte et désabonnement mettent à jour la livraison ou la
  préférence avec une piste d'audit.

## Templates

- Les variables sont substituées textuellement ; aucune valeur utilisateur n'est évaluée comme
  du code.
- Le mode strict rejette une variable manquante au lieu d'envoyer une chaîne vide.
- Les versions dépréciées sont refusées lorsque `templates.allowDeprecated` est faux.
- Les versions publiées sont immuables ; toute modification crée une nouvelle version.

## Secrets et données personnelles

- Les jetons fournisseurs et secrets de webhook ne sont jamais stockés dans les templates, les
  fixtures ou les logs.
- Référencez les secrets via `@raiton/vault`.
- Les coordonnées et payloads de notification sont classifiés et retenus via
  `@raiton/compliance` lorsqu'il est actif.
- Les logs, événements, erreurs et snapshots ne contiennent jamais de jeton, cookie ou donnée
  personnelle brute.

## Pannes fournisseur

- Un fournisseur en échec est réessayé selon `retry.attempts`.
- La chaîne de fallback n'est tentée que pour des canaux autorisés.
- Le taux d'erreur et le statut sont exposés via le diagnostic et Studio.
