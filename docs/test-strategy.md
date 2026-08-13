# Stratégie de tests globale

> Livrable **SP0-T5** — référence : [mobile-agent-flutter.md](mobile-agent-flutter.md) §10,
> [backlog.md](backlog.md) SP0-T5.

## 1. Objectifs

1. Protéger les **calculs financiers** (intérêts, pénalités, amortissement,
   provisions) — le cœur de la valeur ;
2. Garantir l'**idempotence** de la synchronisation (jamais de double débit) ;
3. Vérifier l'**isolation multi-tenant** (RLS) ;
4. Maintenir la **traçabilité** (audit, statuts).

## 2. Niveaux & outillage

| Niveau                         | Outillage                                                              | Périmètre                                            | Couverture cible                        |
| ------------------------------ | ---------------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------- |
| **Unit**                       | Vitest                                                                 | Modules métier : calculs, règles, validations, utils | 80 % lignes (modules financiers : 95 %) |
| **Intégration API**            | Vitest + Supertest + base PG de test (Testcontainers ou compose dédié) | Routes, RLS, idempotence, numérotations              | 70 %                                    |
| **BDD (Gherkin)**              | Vitest-Gherkin / Cucumber                                              | Les 136 user stories (v1+v2) → scénarios exécutables | 100 % des scénarios clés (P1)           |
| **E2E web**                    | Playwright                                                             | Parcours critiques : KYC → crédit → caisse → clôture | Parcours P1 par sprint                  |
| **Widget/Intégration Flutter** | `flutter test` + `integration_test`                                    | File d'attente, détection réseau, écran de synchro   | Idempotence : scénarios dédiés          |
| **Performance**                | k6 (pilote)                                                            | Pull/push de lots, numérotation sous charge          | Seuils définis en Phase 2               |

### 2.1 Suite E2E Playwright (livrée)

La suite vit dans [`e2e/`](../e2e) (workspace `@asuka/e2e`, `@playwright/test`) :

- **Parcours critique API** (`e2e/tests/journey.spec.ts`) : KYC → crédit → caisse →
  clôture sur le serveur HTTP réel (4004) + base PG locale — auth JWT, RBAC par
  rôle, OTP injectés en base (code connu, même pattern que les tests Vitest),
  vérifications d'état en base à chaque étape ;
- **Smoke UI back-office** (`e2e/tests/web-shell.spec.ts`, Chromium) : depuis la
  refonte (page de connexion), `/bo` est protégé — le test crée le tenant
  `TESTE2E`, se connecte via l'API réelle (`loginHttp`) et injecte le jeton dans
  localStorage avant chaque navigation (AuthGate → `/api/v1/me`). Il couvre la
  page de connexion (login réel + bouton « Explorer la démo ») et le rendu des
  écrans (tableau de bord, file KYC, crédits, caisse/clôture, comptabilité) +
  pastille d'état de l'API — activé avec `E2E_WEB=1` ;
- **Exécution** : `yarn e2e` (parcours API) · `E2E_WEB=1 yarn e2e` (tout) ·
  `yarn e2e:install` (browsers). L'API (4004) et le web (3004) sont démarrés
  automatiquement (ou réutilisés) par `webServer` — base locale migrée requise.

> ⚠️ Le parcours E2E est **nightly** (stratégie §4) : le workspace `e2e` n'expose
> pas de script `test` (script `test:e2e`), il n'est donc pas ramassé par
> `yarn test` / turbo. Un tenant dédié `TESTE2E` est créé puis purgé à la fin.

## 3. Priorités par domaine (à risque décroissant)

1. **Financier** — tests de calcul (taux, échéanciers, retards, provisions, FEC) :
   tables de référence par produit, vérifiées par le consultant métier ;
2. **Hors-ligne** — double envoi, envoi partiel, lot renvoyé après timeout,
   conflits, reçu provisoire → définitif (cf. [spike-offline.md](spike-offline.md)) ;
3. **Multi-tenant / RBAC** — accès croisé refusé, permissions par rôle/groupe,
   délégations ;
4. **Caisse** — clôtures, écarts (procédures), plafonds, double validation + OTP ;
5. **Comptabilité** — équilibre des écritures, contre-passations, clôtures.

## 4. CI multi-niveaux (à chaque PR + nightly)

```
PR : lint → typecheck → unit → intégration (base fraîche : migrate + seeds) → coverage
Nightly : E2E Playwright + tests Flutter (appareils simulés) + test restauration DRP
Release : performance k6 (seuils) + audit sécurité (yarn audit) + recette manuelle
```

- **La base de test est recréée** à chaque exécution (`migrate` + seeds idempotents)
  — c'est aussi la validation DDL en continu (SP0-T3 DoD) ;
- Les tests d'isolation multi-tenant tournent **toujours** (jamais de disable).

## 5. Fixtures & jeux de données

- **Seeds de référence** : SYSCOHADA, rôles pré-configurés, produit standard
  (dossier + assurance + pénalités) — idempotents ;
- **Jeux de calcul** : échéanciers attendus par scénario (montant, taux, durée,
  amortissement constant/dégressif) — figés dans `packages/database/fixtures/` ;
- **Scénarios hors-ligne** : scripté dans le spike (coupures avion, timeouts).

## 6. Templates & conventions

- Nommage : `*.test.ts` à côté du module ; Gherkin : `.feature` relié aux stories ;
- Chaque story P1 possède au moins un scénario BDD tracé (`US-C-29 → `) ;
- Les tests ne dépendent **jamais** de l'heure réelle (horloge injectée).

> ⚠️ Dette à surveiller : les tests E2E Flutter nécessitent un **banc d'appareils**
> (émulateurs + vraies coupures) — provisionné en Phase 4, scénarios écrits dès
> le spike (SP0-T8).
