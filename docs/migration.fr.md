[English](./migration.md) | **Français**

# Guide de migration — @raiton/notify

## Compatibilité

- Raiton : `>=6.23.2-beta.51 <7.0.0`
- Version de configuration : `1`
- Version de contrat : `1.0.0`

Le module refuse de démarrer lorsque la version de configuration est incompatible ou que la
plage du framework n'est pas satisfaite.

## Checklist de mise à jour

1. Lire `CHANGELOG.md` et identifier les ruptures.
2. Exécuter `raiton notify doctor` sur une copie du projet.
3. Régénérer le plan de persistance avec `raiton notify generate` si le modèle canonique ou le
   contrat d'adaptateur a changé (y compris suppression et opérations de suppression de données).
4. Conserver les versions de templates existantes ; créer une nouvelle version plutôt que
   modifier une version publiée.
5. Exécuter `bun run typecheck` et `bun test tests`.

## Versions de templates

Les versions de templates sont immuables. Une nouvelle activation déprécie la version
courante précédente, qui reste lisible seulement si `templates.allowDeprecated` est vrai. Les
dates de retrait sont exposées dans les aperçus et les avertissements de livraison.

## Changement de signature des webhooks

L'entrée de signature est `timestamp.raw` en HMAC-SHA256. Un changement de ce schéma est une
rupture majeure et s'accompagne d'une note de compatibilité et d'une fenêtre de migration.

## Contrat fournisseur

Ajouter une méthode obligatoire à `NotificationProvider` est une rupture majeure. Les
capacités optionnelles doivent se dégrader explicitement au lieu de perdre des messages
silencieusement.
