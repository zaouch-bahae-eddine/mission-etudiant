# Mission Étudiant

## Structure du projet

- Le dossier `front-end/` contient le frontend Vue 3, TypeScript, Vite, Tailwind CSS et PrimeVue. Les routes sont dans `front-end/src/router/index.ts`, les composants partagés dans `front-end/src/components/` et les stores Pinia dans `front-end/src/stores/`.
- Le backend NestJS est dans `back-end/`. Il utilise Sequelize avec PostgreSQL, Redis pour le cache et Socket.IO pour la messagerie. Consulte `back-end/AGENTS.md` pour les consignes propres au backend et le diagnostic en production.

## Interface

- Conserve la charte violette, les libellés en français et les illustrations existantes. Les images des en-têtes restent statiques.
- Réutilise `PageHeader` pour les bandeaux et les classes `page-banner` et `page-banner__title` quand l’en-tête nécessite une mise en page particulière.
- Réutilise `MissionCardContent` et `MissionPriceBadge` pour les cartes et leurs prix. Le sac d’argent déborde du badge et le montant reste annoncé en euros. Sous 506 px, l’image des cartes du feed occupe toute la largeur en haut. Le contenu au-dessus du pied de carte ouvre la fiche. L’auteur et les boutons du pied de carte gardent leurs propres actions.
- Réutilise `ConversationMissionHeader`, `MessageInput` et `MissionGallery` pour les aperçus de mission, la saisie avec emojis et les galeries. Respecte les transitions de couleur de 150 ms et le réglage de réduction des animations définis dans `front-end/src/index.css`.

## Pagination et cache

- Le feed, les conversations, l’historique des messages, les avis et les candidatures utilisent `nextCursor`. Les listes peuvent avoir des contrats différents. Vérifie l’endpoint et ses consommateurs avant de modifier leur pagination.
- Le feed monte seulement les cartes proches de la zone visible. Le retour depuis une fiche restaure les missions chargées, les filtres et la position de défilement. Les modifications de filtre repartent du début.
- Utilise le `CacheService` backend pour profiter du SingleFlight. Vérifie les autorisations avant toute lecture de cache qui en dépend, stocke des données sérialisables et invalide les clés concernées après le commit PostgreSQL. Pour les listes paginées, respecte le périmètre de cache existant. Les recherches et pages suivantes interrogent généralement la base directement.

## Vérification

- Depuis `front-end/` sous Windows, lance `npm.cmd run type-check` pour les types et `npm.cmd run build` pour le build frontend. Vite se lance avec `npm.cmd run dev`.
- Depuis `back-end/`, vérifie les types avec `node node_modules/typescript/bin/tsc -p tsconfig.build.json --noEmit --incremental false`.
- Pour une suite backend ciblée, lance `node --env-file=.env node_modules/vitest/vitest.mjs run <chemin-du-test>` depuis `back-end/`. Les suites d’intégration qui utilisent PostgreSQL et Redis ont besoin des services locaux.
