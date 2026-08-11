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
