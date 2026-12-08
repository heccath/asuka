# Sécurité & Conformité

## 1. Vue d'ensemble

La plateforme manipule des **données financières et personnelles sensibles**. Ce document
couvre la sécurité applicative, la protection des données, la **conformité LCB-FT**
(lutte contre le blanchiment et le financement du terrorisme) et les obligations
réglementaires locales (protection des données personnelles, RGPD le cas échéant).

Le contrôle d'accès (RBAC, permissions, menu dynamique) est documenté dans
[Acteurs & Accès](actors.md) ; la double validation dans sa §9.

## 2. Sécurité des accès

- **Authentification** : mots de passe robustes (politique de complexité, expiration),
  **OTP SMS** pour les actions sensibles, **verrouillage** après échecs répétés ;
- **Sessions** : expiration automatique, révocation à distance (déconnexion globale d'un
  utilisateur), historique des connexions (appareil, IP) ;
- **Délégation temporaire** tracée (voir [Acteurs & Accès](actors.md), §9) ;
- **Rôles & permissions** : principe du **moindre privilège**, scopage par structure
  (un caissier d'agence ne voit que son agence) ;
- **Espace client** : double vérification (OTP) pour les actions sensibles
  (voir [Espace client](client-portal.md)).

## 3. Audit trail (traçabilité)

> **✅ Sprint 20 livré (SP20-T3 — audit sécurité)** :
>
> - Script `scripts/audit.mjs` durci — faux positifs éliminés (URLs locales de
>   dev, fixtures de test, artefacts de build `storybook-static`) → **0 secret
>   détecté** ; ESLint, TypeScript et dépendances ✓ (CI job sécurité bloquant) ;
> - **Faille corrigée** : le `ALTER DEFAULT PRIVILEGES` global (0002) accordait
>   DML à `asuka_app` sur toute nouvelle table — `support_sessions` devait rester
>   **hors d'atteinte directe** (accès via fonctions SECURITY DEFINER uniquement).
>   `REVOKE` explicite ajouté en 0017 + test de non-régression
>   (`supervision.test.ts` — audit de privilèges : aucun ACL direct, SELECT refusé
>   42501, immuabilité `audit_log`).
> - L'**exercice DRP (SP20-T3)** a servi de contrôle indépendant : RLS/force
>   intactes après restauration, GRANTs conformes.
>
> **Convention (importante)** : la migration 0002 pose un `ALTER DEFAULT
PRIVILEGES` global (DML sur toutes les tables pour `asuka_app`) — c'est le
> socle pour les tables métier. **Toute future table sensible** (accès via
> fonctions `SECURITY DEFINER` uniquement, ex. `support_sessions`) **doit
> déclarer un `REVOKE ALL ... FROM asuka_app` explicite** dans sa migration,
> sinon elle hérite silencieusement des droits par défaut. Le test
> `support_sessions : aucun privilège direct` protège cette table de référence ;
> il doit être dupliqué pour chaque nouvelle table sensible.

Chaque action significative est journalisée (horodatage, utilisateur, terminal, version
de l'app, données avant/après) :

- opérations de caisse, écritures comptables, validations ;
- modifications de configuration (produits, profils, permissions) ;
- consultations de données sensibles (fichier client, relevé) ;
- exports et imports de données.

L'audit trail est **inmodifiable** (écriture seule), consultable par les rôles autorisés,
et exportable pour les auditeurs. Durée de conservation conforme à la réglementation.

> **✅ Sprint 20 (US-P-26)** : les **accès support** sont des sessions temporaires
> (5 à 240 min) ouvertes uniquement par super admin ou rôle « support », tracées
> dans l'audit (`support.session_opened` / `support.session_closed`) — jamais
> d'accès silencieux. La table `support_sessions` est hors d'atteinte directe de
> l'application (fonctions SECURITY DEFINER uniquement) — [multi-tenant.md](multi-tenant.md) §5.1.

## 4. Protection des données personnelles

- **Base légale** : consentement explicite pour les données personnelles ; finalité
  limitée (KYC, gestion de crédit, relances) ;
- **Minimisation** : collecte limitée aux données nécessaires ;
- **Droits des personnes** : accès, rectification, effacement (dans les limites légales
  — une dette ne peut être « effacée »), portabilité ;
- **Consentements communication** : canaux et catégories choisis par le client
  (voir [Notifications](notifications.md)) ;
- **Sous-traitants** : passerelles SMS, agrégateurs de paiement, hébergeur — cadre
  contractuel et registre des traitements ;
- **Conservation** : durées de rétention par type de donnée, archivage, purge automatique ;
- **Violation de données** : détection, notification à l'autorité et aux personnes
  concernées selon les délais réglementaires.

## 5. Conformité LCB-FT (Anti-blanchiment)

La plateforme aide les opérateurs à respecter leurs obligations (souvent via la cellule
nationale de renseignement financier — type CENTIF/GABAC selon les pays) :

- **Vigilance** :
  - **KYC obligatoire** avant toute opération (voir [Cycle de vie client](client-lifecycle.md)) ;
  - **vigilance renforcée** pour les opérations au-delà d'un seuil, les personnes
    politiquement exposées (PPE), les transactions inhabituelles ;
  - **gel des avoirs** : liste des personnes/entités sanctionnées (blocage automatique) ;
- **Seuils** : paramétrables par opérateur (ex. opérations fractionnées au-delà du seuil) ;
- **Déclaration d'opérations suspectes (DOS)** : détection d'alertes (fractionnement,
  opérations anormales), constitution du dossier, **déclaration tracée** à l'autorité ;
- **Archivage** : pièces et alertes conservées selon les délais réglementaires (souvent
  5 ans ou plus) ;
- **Formation & rôles** : un **responsable de conformité** par opérateur valide les
  alertes et les déclarations.

## 6. Sécurité technique

- **Transport** : TLS partout (API, web, mobile) ;
- **Stockage** : chiffrement au repos des données sensibles ; secrets (clés API, tokens)
  jamais en clair ;
- **Sauvegardes** : sauvegardes chiffrées, tests de restauration, **plan de reprise
  d'activité (PRA)** et de continuité (PCA) ;
- **Durcissement** : gestion des dépendances (audit régulier — `yarn audit` est intégré
  aux scripts du projet, voir [Scripts](scripts.md)), mise à jour des bibliothèques,
  scans de vulnérabilités ;
- **Durcissement HTTP (✅ Sprint 9, SP9-T1)** : limiteur global par IP
  (600 req/min — 10/min sur login/OTP), CORS restreint (`CORS_ORIGINS`),
  body limit 1 Mo, timeout 30 s, `X-Request-Id` + logs structurés JSON,
  `yarn npm audit` en gate CI bloquante (job `security`).
- **Hors-ligne** : les données synchronisées sur les appareils des agents sont
  **chiffrées** et effaçables à distance (perte de téléphone).

## 7. Rôles & permissions

- **Responsable conformité** : alertes, DOS, gel des avoirs ;
- **DPO / référent données** : registre, droits des personnes ;
- **Admin technique** : utilisateurs, sessions, sauvegardes ;
- Module **Sécurité & Conformité** dans la matrice des permissions
  (voir [Acteurs & Accès](actors.md)).

## 8. Décisions actées

| #   | Décision                                            | Détail d'implémentation                                                                                                                                                                                                                                                                                                                                                 |
| --- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **OTP SMS sur toutes les actions sensibles**        | Envoi d'un code à usage unique par SMS pour toute action sensible, en interne (décaissement, retrait, clôture avec écart, transfert, modification de configuration) et côté client (retrait en ligne, modification des coordonnées bancaires). L'OTP s'ajoute à la double validation par 2ᵉ utilisateur (voir [Acteurs & Accès](actors.md), §9) — il n'en dispense pas. |
| 2   | **Signature : consentement tracé en v1**            | Les contrats sont signés via un consentement cliquable **horodaté et journalisé** (qui, quand, version du contrat, terminal). La **e-signature avancée** (certificats, conformité type eIDAS/OHADA) est prévue en v2 — voir [Gestion documentaire](document-management.md).                                                                                             |
| 3   | **Conservation KYC : 5 ans après fin de relation**  | Les pièces KYC sont conservées **5 ans après la dernière opération du client** (standard LCB-FT), puis archivées et purgées (voir [Gestion documentaire](document-management.md)). Durée paramétrable par opérateur si la réglementation locale l'exige.                                                                                                                |
| 4   | **Gel des avoirs : abonnement + manuel**            | Mise à jour des listes de personnes/entités sanctionnées via un **flux automatisé** (liste nationale/internationale) complété par des **ajouts manuels** de l'opérateur. Toute modification est tracée et datée.                                                                                                                                                        |
| 5   | **Rate limiting & durcissement HTTP (✅ Sprint 9)** | Limiteur global 600 req/min/IP (10/min sur login/OTP) — en mémoire pour le pilote mono-instance, Redis si plusieurs instances ; CORS restreint par `CORS_ORIGINS` ; body limit 1 Mo ; timeout 30 s ; `X-Request-Id` (corrélation logs/support) ; `yarn npm audit` en gate CI bloquante.                                                                                 |

## 9. ES-PRISMA-RLS (phase 4, 28/11/2026) — état du client Prisma vis-à-vis du RLS

`getDb()` (Drizzle) applique toujours le RLS par structure (`SET LOCAL` posé par
`tenantMiddleware`, même connexion). `getPrisma()` ne l'applique PAS — c'est un choix
d'architecture antérieur à cette phase (filtre `tenantId`/scopage manuel dans le code
appelant), documenté dans `apps/api/src/db/prisma-client.ts`.

Un client Prisma RLS-strict existe (`getScopedPrisma()`, branché sur `scoped-pool.ts` —
même connexion que `getDb()`, `release()` neutralisé pour ne pas relâcher la transaction
HTTP en cours, garde explicite contre `prisma.$transaction()`) mais **n'est pas branché
par défaut sur `getPrisma()`** : essayé pendant cette phase, puis retiré après avoir cassé
65 tests — plusieurs appelants (ex. `notifyNewUser` dans `portal/service.ts`) lancent une
requête Prisma **après** la réponse HTTP, sans l'attendre, et la transaction partagée est
déjà relâchée à ce moment-là. La migration vers le client RLS-strict doit donc se faire
appelant par appelant (`getScopedPrisma()` directement, en vérifiant l'absence de ce
motif « fire-and-forget »), jamais en changeant `getPrisma()` lui-même. Détail dans
[decisions-phase4.md](decisions-phase4.md).
