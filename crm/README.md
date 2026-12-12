# LeJobEtudiant CRM

L’application Vue utilise l’API NestJS du projet. Elle ne nécessite aucune migration SQL.

## Accès local

1. Dans `back-end/.env`, renseignez `CRM_ADMIN_USER_IDS` avec les identifiants numériques des comptes autorisés, séparés par des virgules. Une liste vide refuse tous les accès. Cette variable reste exclusivement côté serveur.
2. Redémarrez l’API sur le port 3000 avec `npm.cmd run start:dev` depuis `back-end/`. Le worker existant traite le nettoyage des documents après décision. Lancez-le s’il est arrêté.
3. Depuis `crm/`, exécutez `npm.cmd ci` puis `npm.cmd run dev`. Ouvrez [le CRM local](http://127.0.0.1:7316) et connectez-vous avec l’adresse et le mot de passe du compte autorisé. Les jetons restent en mémoire, une actualisation complète de la page nécessite une nouvelle connexion.

## Dossiers

La vue **À examiner** affiche les dernières demandes en `MANUAL_REVIEW`. La recherche accepte un nom, une adresse e-mail ou le numéro du dossier. La vue **Toutes** inclut les autres statuts et les dossiers remplacés. Les pièces ne sont accessibles que pour une demande à examiner appartenant à un autre compte.

La validation et le refus sont définitifs pour la demande. Le motif d’un refus reste interne. La décision et la notification sont enregistrées ensemble. L’étudiant connecté est prévenu via Socket.IO. Le worker supprime ensuite les justificatifs selon le traitement existant.

## Vérification

Depuis `crm/`, `npm.cmd run build` vérifie les types et génère `dist/`. Le serveur de développement relaie `/api` vers NestJS. Pour servir le build ailleurs, configurez le même relais sur une origine HTTPS dédiée au CRM.
