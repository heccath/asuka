# Décisions de la phase 3 — plan ERP global

Document de décision pour la **phase 3** de [plan-erp-global.md](plan-erp-global.md) (« Identité, accès et canaux de confiance »). Même format que [decisions-phase1.md](decisions-phase1.md) et [decisions-phase2.md](decisions-phase2.md).

Date : 28/11/2026.

## DEC-P3-pool — Prisma devient multipliable par IMF (précision de DEC-P0)

**Rappel de DEC-P0** (phase 2) : ne pas brancher `scoped-pool.ts` maintenant — ce chantier (rendre Prisma RLS-strict) est reporté en phase 4 sous `ES-PRISMA-RLS`.

**Ce que cette décision NE couvrait PAS**, découvert en construisant la connexion par IMF : `auth/service.ts` (login, réinitialisation, invitation, impersonation) repose presque entièrement sur `getPrisma()` (10 appels). Sans changement, **tout le parcours de connexion aurait continué à lire l'IMF par défaut quel que soit le slug demandé** — un trou bien plus grave que l'absence de RLS, puisqu'il aurait rendu le multi-IMF inopérant sur son usage le plus critique.

**Décision** : `getPrisma()` résout désormais un **client Prisma par pool** (donc par IMF), mis en cache, au lieu d'un singleton unique — voir `apps/api/src/db/prisma-client.ts` (`prismaFor`). Cela ne touche **pas** au comportement RLS-bypass de Prisma (toujours sans RLS, comme avant), seulement à la **base ciblée**. `ES-PRISMA-RLS` reste un chantier séparé, à faire en phase 4.

## DEC-P3-connexion — Résolution de l'IMF par requête

**Décision** : un claim `est` (slug IMF) est ajouté aux deux jetons (interne et client), posé par `establishmentMiddleware` à partir de :

1. `req.auth.est` (jeton déjà vérifié) pour les routes authentifiées ;
2. `req.body.est` pour login et les deux routes publiques du portail client (`auth/request`, `auth/verify`) — aucun jeton n'existe encore à ce stade.

Le pool résolu est posé dans un contexte ambiant (`establishmentContext`, `AsyncLocalStorage`) que lisent `getDb()`, `getPrisma()`, `getRequestPool()` — **aucune signature de fonction existante n'a changé** (`login()`, `createSession()`, etc. gardent leurs paramètres actuels). C'est le même principe que `requestContext` (db/context.ts), déjà en place pour la transaction HTTP.

**Mono-IMF (comportement par défaut, `ASUKA_CONTROL_URL` absent)** : `establishmentMiddleware` est un no-op immédiat, `getRequestPool()` renvoie toujours le pool historique. Vérifié par la suite complète (374 tests, tous verts) rejouée sans aucune modification après ce chantier.

**Multi-IMF, vérifié par un test dédié** (`apps/api/src/multi-imf/isolation.test.ts`, invoqué par `apps/api/scripts/run-multi-imf-isolation-test.mjs`) : deux IMF avec un identifiant de connexion **identique** (même e-mail) résolvent vers deux comptes différents, avec des jetons différents ; un slug inconnu est refusé.

## DEC-P3-jobs — Jobs planifiés par IMF

**Décision** : `runDueJobs` (scheduler) et l'entretien périodique (purge OTP/sessions, `MaintenanceService`) bouclent sur chaque IMF active en multi-IMF, sur le pool par défaut sinon — **comportement mono-IMF strictement inchangé** (pas de transaction ajoutée autour de `job.run()`, qui n'en avait pas avant). Une IMF en échec n'empêche pas les autres.

## DEC-P3-failfast — Passerelle SMS obligatoire en production

**Décision** (RG-Q1-FAILFAST, déjà actée par `plan-rg-decisions.md`, non implémentée avant cette phase) : le serveur **refuse de démarrer** en `NODE_ENV=production` sans `SMS_PROVIDER_URL` configurée. Avant cette phase, l'absence de passerelle était seulement journalisée au moment de l'envoi (`otp.ts`), sans bloquer le démarrage — un OTP qui ne partait jamais aurait pu passer inaperçu. Implémenté dans `apps/api/src/auth/sms-sender.ts` (`assertSmsGatewayConfigured`), appelé depuis `main.ts`, testé (4 cas).

## Constats : items déjà résolus (documentation périmée)

Comme en phase 1, plusieurs items signalés « ouverts » se sont révélés déjà traités :

- **`CONF-OTPPURGE`** (« `client_otps` jamais purgée ») — **faux**. `maintenance.service.ts` purge `client_otps` après 24 h et `client_sessions` après 90 jours, sur un timer dédié (`MaintenanceService`), déjà testé (`maintenance.test.ts`). Seule la boucle multi-IMF manquait — ajoutée dans cette phase (`runMaintenanceEverywhere`).
- **`CONF-TESTREVOC`** (révocation de session testée) — déjà couvert : `client-portal.test.ts` teste « tous mes appareils » (V-03), la rotation au renouvellement et le rejet d'une session révoquée.
- **`RG-Q3-INTERDIT`** (aucun rôle « client », aucune ligne `users` correspondant à un client) — vérifié par requête SQL directe sur la base de test : aucun rôle dont le code contient « client », aucun `users` partageant un téléphone avec un `clients`. Conforme.

## Hors périmètre de cette phase, documenté

- **`RG-Q1-KPI`** (taux de réussite, délai et coût mesurés sur un numéro réel) : nécessite un compte actif chez un fournisseur SMS réel — hors de portée de ce poste de travail. Le mécanisme (`assertSmsGatewayConfigured`, `HttpSmsSender`) est prêt à le recevoir.
- **Choix définitif du fournisseur SMS/mobile money** : renvoyé en phase 1 (DEC-3), toujours provisoire.
- **`ANA-P2-12`** (notifications SMS/e-mail réellement branchées en service courant, pas seulement l'OTP) : le canal SMS OTP est prêt (fail-fast, adaptateur HTTP) ; les notifications métier (relances, accusés) restent à vérifier phase par phase dans les modules concernés (recouvrement, campagnes) — non repris ici.
- **`metrics.ts`** : continue de ne reporter que les statistiques du pool par défaut en multi-IMF (pas d'agrégation par IMF). Limitation documentée, pas bloquante pour 3 à 5 IMF.
