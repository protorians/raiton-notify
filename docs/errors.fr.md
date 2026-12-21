[English](./errors.md) | **Français**

# Catalogue d'erreurs — @raiton/notify

Chaque erreur possède un code stable, un statut HTTP, un message français par défaut et une
ancre de documentation. Les codes ne révèlent jamais l'existence d'un enregistrement ou d'un
tenant.

| Code | Statut | Signification | Remédiation |
|---|---|---|---|
| `NOTIFY_CONFIG_INVALID` | 500 | La configuration est invalide. | Corrigez le champ signalé ; exécutez `raiton notify doctor`. |
| `NOTIFY_CONTRACT_INCOMPATIBLE` | 500 | La version de configuration ou de contrat est incompatible. | Suivez `docs/migration.md`. |
| `NOTIFY_CAPABILITY_UNKNOWN` | 500 | Capacité inconnue. | Utilisez un identifiant, code ou alias de `CAPABILITIES`. |
| `NOTIFY_CAPABILITY_DEPENDENCY` | 500 | Une dépendance de capacité manque. | Activez la capacité requise. |
| `NOTIFY_CAPABILITY_DISABLED` | 403 | La capacité est désactivée. | Activez-la dans la configuration. |
| `NOTIFY_SECRET_MISSING` | 500 | Un secret requis est absent. | Définissez le secret entrant ou référencez-le via `@raiton/vault`. |
| `NOTIFY_ADAPTER_MISSING` | 500 | Aucun adaptateur de persistance. | Fournissez `MemoryNotifyAdapter` ou un adaptateur généré. |
| `NOTIFY_ADAPTER_INCOMPLETE` | 500 | L'adaptateur ne supporte pas une capacité active ou des opérations nommées. | Implémentez les opérations listées dans `details.missing`. |
| `NOTIFY_DUPLICATE_PACKAGE` | 500 | Deux copies physiques du module sont chargées. | Dédupliquez `@raiton/notify` dans le graphe de dépendances. |
| `NOTIFY_TENANT_REQUIRED` | 403 | Un tenant est requis. | Résolvez le tenant côté serveur. |
| `NOTIFY_TENANT_FORBIDDEN` | 403 | Accès inter-tenant refusé. | Interrogez avec le tenant effectif. |
| `NOTIFY_CHANNEL_UNKNOWN` | 422 | Canal inconnu. | Utilisez `email`, `sms`, `push` ou `in-app`. |
| `NOTIFY_CHANNEL_DISABLED` | 403 | Canal désactivé. | Activez le canal ou choisissez-en un autre. |
| `NOTIFY_PROVIDER_MISSING` | 500 | Aucun fournisseur pour le canal. | Enregistrez un `NotificationProvider`. |
| `NOTIFY_PROVIDER_UNAVAILABLE` | 503 | Fournisseur désactivé ou indisponible. | Inspectez sa santé ; réessayez ou basculez. |
| `NOTIFY_TEMPLATE_NOT_FOUND` | 404 | Template inconnu. | Créez le template ou passez `data.body`. |
| `NOTIFY_TEMPLATE_INVALID` | 422 | Template invalide ou variable manquante. | Corrigez le contenu ou fournissez les variables. |
| `NOTIFY_TEMPLATE_VERSION_NOT_FOUND` | 404 | Version de template inconnue. | Utilisez une version retournée par `listVersions`. |
| `NOTIFY_TEMPLATE_DEPRECATED` | 409 | Version dépréciée et bloquée. | Migrez ou activez `templates.allowDeprecated`. |
| `NOTIFY_TEMPLATE_CONFLICT` | 409 | Template ou version déjà existant. | Choisissez un autre nom ou une autre version. |
| `NOTIFY_NOTIFICATION_NOT_FOUND` | 404 | Notification inconnue. | Vérifiez l'identifiant et le tenant. |
| `NOTIFY_NOTIFICATION_UNDELIVERABLE` | 409 | Aucun canal autorisé ne subsiste. | Inspectez préférences, consentement et plage horaire. |
| `NOTIFY_DELIVERY_NOT_FOUND` | 404 | Livraison inconnue. | Vérifiez l'identifiant de livraison ou de notification. |
| `NOTIFY_DELIVERY_FAILED` | 502 | Toutes les tentatives ont échoué. | Inspectez les erreurs fournisseur et le fallback. |
| `NOTIFY_PREFERENCE_NOT_FOUND` | 404 | Préférence inconnue. | Vérifiez l'identifiant. |
| `NOTIFY_PREFERENCE_INVALID` | 422 | Préférence invalide. | Corrigez canal, catégorie, locale ou plage horaire. |
| `NOTIFY_DIGEST_INVALID` | 422 | Entrée ou fenêtre de digest invalide. | Corrigez utilisateur, catégorie ou fenêtre. |
| `NOTIFY_DIGEST_NOT_FOUND` | 404 | Digest inconnu. | Vérifiez l'identifiant. |
| `NOTIFY_INBOUND_INVALID` | 422 | Payload entrant invalide. | Fournissez une source et un payload. |
| `NOTIFY_INBOUND_UNSIGNED` | 401 | Signature ou timestamp invalide. | Signez `timestamp.raw` en HMAC-SHA256. |
| `NOTIFY_INBOUND_REPLAY` | 409 | L'identifiant d'événement a déjà été traité. | Traitez comme un doublon et arrêtez. |
| `NOTIFY_INBOUND_DUPLICATE` | 409 | Le message entrant existe déjà. | Traitez comme un doublon et arrêtez. |
| `NOTIFY_INBOUND_ATTACHMENT_REJECTED` | 422 | Une pièce jointe entrante a échoué à l'analyse ou au stockage. | Configurez les hooks `scanAttachment`/`storeAttachment` et rejetez les fichiers malveillants. |
| `NOTIFY_RATE_LIMITED` | 429 | Limite de débit fournisseur atteinte. | Réessayez plus tard ou activez le fallback. |
| `NOTIFY_BUDGET_EXCEEDED` | 429 | Quota ou budget dépassé. | Inspectez la dimension signalée. |
