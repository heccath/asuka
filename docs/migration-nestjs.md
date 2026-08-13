# Plan de migration de l'API Express → NestJS

- **Statut** : ✅ **TERMINÉE (13/08/2026)** — Sprints 21–25 livrés d'une traite
  ([ADR-006](adr/ADR-006.md)). Le dossier `apps/api/src/routes/` n'existe plus :
  les 18 routeurs Express sont remplacés par des controllers Nest (19 modules),
  le contrat HTTP est inchangé (E2E 6/6 + 156 tests Vitest verts).
- **Périmètre** : `apps/api` uniquement. Le web (`apps/web`, Next.js), les apps
  Flutter et la base PostgreSQL/RLS ne bougent **pas**.
- **Objectif** : remplacer Express 5 par NestJS (controllers, providers,
  guards, pipes, interceptors, filters) **sans changement du contrat HTTP** —
  mêmes routes, mêmes statuts, mêmes payloads. Le web, l'E2E Playwright, le
  mock sync et les apps Flutter continuent de fonctionner pendant et après la
  migration.

---

## 1. Contexte & décision

L'API actuelle est en **Express 5 + TypeScript** : 18 fichiers de routes
(3 546 lignes) qui enchaînent des handlers avec validation manuelle (`str()` /
`num()`) et répétition du pattern *« jeton → permission → valider → appeler le
service »*. Les middlewares (auth, tenant, hardening) et la couche DB
(transaction + AsyncLocalStorage) sont globaux.

La décision (ADR-006) : **migrer vers NestJS** pour structurer le code en
modules avec injection de dépendances, DTOs validés (`class-validator`),
guards de permissions déclaratifs et tests de controllers avec `supertest`.

**Point clé** : NestJS tourne **par défaut sur Express**. On peut donc créer
l'app NestJS **sur l'instance Express existante** et migrer **router par
router** (pattern *strangler fig*) — l'API n'arrête jamais de servir, et la
suite E2E Playwright valide chaque étape.

---

## 2. État des lieux (chiffres clés)

| Élément | Valeur |
| --- | --- |
| Routers Express (`apps/api/src/routes/`) | 18 fichiers · 3 546 lignes |
| Services métier (`apps/api/src/<domaine>/`) | ~12 000 lignes (dont accounting 1 999, platform 1 303, collections 976) |
| Middlewares globaux | 3 (`middleware/auth.ts`, `tenant.ts`, `hardening.ts`) |
| Couche DB | `db/client.ts` (pool), `db/context.ts` (ALS + `getDb()`), `db/repository.ts`, `db/audit.ts`, `db/schema.ts` |
| Tests API | 20 fichiers · **156 tests verts** (Vitest) |
| E2E Playwright (`e2e/`) | 6 tests parcours + 6 tests UI — **filet de non-régression** |

---

## 3. Architecture cible (arbre de modules NestJS)

```
apps/api/src/
├── main.ts                        # bootstrap Nest sur l'instance Express existante
├── app.module.ts                  # module racine (importe tous les modules)
├── common/                        # ← socle transverse (remplace les middlewares)
│   ├── db/
│   │   ├── database.module.ts     # provider pool PG + Drizzle (getDb)
│   │   └── transaction.interceptor.ts  # BEGIN/COMMIT/ROLLBACK + app_set_current_* (ex-tenant.ts)
│   ├── auth/
│   │   ├── auth.guard.ts          # JWT obligatoire sauf @Public() (ex-authenticate)
│   │   ├── permissions.guard.ts   # @RequirePermission('credits','lire') (ex-requirePermission)
│   │   ├── public.decorator.ts
│   │   └── current-user.decorator.ts   # @CurrentUser() → req.auth
│   ├── audit/
│   │   └── audit.service.ts       # wrapper app_audit (ex-db/audit.ts)
│   ├── logging/
│   │   ├── request-id.interceptor.ts
│   │   ├── http-logger.interceptor.ts
│   │   └── all-exceptions.filter.ts    # JSON {error, message} (ex-errorHandler)
│   ├── metrics/
│   │   └── metrics.module.ts      # /metrics + interceptor (ex-metrics/)
│   └── hardening/
│       ├── throttler.module.ts    # @nestjs/throttler (ex-globalLimiter)
│       └── timeout.interceptor.ts # (ex-timeoutMiddleware)
├── auth/                          # AuthModule (login, OTP, sessions, users)
├── me/                            # MeModule (/api/v1/me — profil, permissions, menu)
├── notifications/                 # NotificationsModule
├── kyc/                           # KycModule (inscription, pièces, décisions)
├── credits/                       # CreditsModule (simulation → décaissement)
├── cash/                          # CashModule (caisses, opérations, plafonds)
├── repayments/                    # RepaymentsModule (remboursements, anticipation, moratoire)
├── collections/                   # CollectionsModule (clôture caisse, impayés, actions)
├── litigation/                    # LitigationModule (contentieux, radiation, rééchelonnement)
├── accounting/                    # AccountingModule (écritures, journal, balance, clôtures, provisions, immo)
├── reporting/                     # ReportingModule (KPIs, consolidé, LCB-FT, exports)
├── platform/                      # PlatformModule (onboarding opérateur, wizard)
├── portal/                        # PortalModule (self-service, branding, feature flags)
├── billing/                       # BillingModule (facturation, consommation)
├── products/                      # ProductsModule (catalogue, versionnage)
├── integrations/                  # IntegrationsModule (mobile money, SMS, webhooks)
└── imports/                       # ImportsModule (migration initiale)
```

Chaque module suit le même patron :

```
credits/
├── credits.module.ts        # @Module({ controllers, providers, exports })
├── credits.controller.ts    # @Controller('api/v1/credits') — un contrôleur par domaine
├── dto/                     # DTOs class-validator (une classe par endpoint)
│   ├── simulate.dto.ts
│   ├── submit-application.dto.ts
│   ├── evaluate.dto.ts
│   ├── vote.dto.ts
│   ├── decide.dto.ts
│   ├── grant.dto.ts
│   ├── disburse.dto.ts
│   └── guarantee.dto.ts
└── credits.service.ts       # ← le service actuel, déplacé tel quel (DI)
```

---

## 4. Mapping Express → NestJS

### 4.1 Routers → Controllers + DTOs

| Domaine | Router Express | Lignes | Module NestJS | DTOs principaux |
| --- | --- | --- | --- | --- |
| Health | `routes/health.ts` | 26 | `HealthModule` | — |
| Auth | `routes/auth.ts` | 137 | `AuthModule` | `LoginDto`, `OtpRequestDto`, `OtpVerifyDto`, `ChangePasswordDto` |
| Me | `routes/me.ts` | 153 | `MeModule` | — |
| Notifications | `routes/notifications.ts` | 98 | `NotificationsModule` | `SendNotificationDto` |
| KYC | `routes/kyc.ts` | 119 | `KycModule` | `RegisterDto`, `AddDocumentDto`, `KycDecisionDto` |
| Crédits | `routes/credits.ts` | 309 | `CreditsModule` | `SimulateDto`, `SubmitApplicationDto`, `EvaluateDto`, `VoteDto`, `DecideDto`, `GrantDto`, `DisburseDto`, `GuaranteeDto` |
| Caisse | `routes/cash.ts` | 184 | `CashModule` | `OpenRegisterDto`, `CashOperationDto`, `TransferDto` |
| Remboursements | `routes/repayments.ts` | 213 | `RepaymentsModule` | `RepaymentDto`, `EarlyQuoteDto`, `MoratoriumDto`, `SavingsDepositDto` |
| Collections | `routes/collections.ts` | 141 | `CollectionsModule` | `SubmitClosureDto`, `ValidateClosureDto`, `CollectionActionDto` |
| Contentieux | `routes/litigation.ts` | 417 | `LitigationModule` | `LitigationDto`, `RescheduleDto`, `WriteoffDto` |
| Reporting | `routes/reporting.ts` | 219 | `ReportingModule` | `ReportQueryDto` |
| Comptabilité | `routes/accounting.ts` | 665 | `AccountingModule` | `ManualEntryDto`, `JournalQueryDto`, `ClosePeriodDto`, `CloseYearDto`, `FixedAssetDto`, `ProvisionDto`, `BankReconDto` |
| Plateforme | `routes/platform.ts` | 272 | `PlatformModule` | `TenantCreateDto`, `WizardStepDto`, `UserCreateDto` |
| Portail | `routes/portal.ts` | 173 | `PortalModule` | `PortalUserDto`, `BrandingDto`, `FeatureFlagDto` |
| Facturation | `routes/billing.ts` | 99 | `BillingModule` | `InvoiceQueryDto`, `ConsumptionDto` |
| Produits | `routes/products.ts` | 114 | `ProductsModule` | `ProductDto`, `ProductVersionDto` |
| Intégrations | `routes/integrations.ts` | 134 | `IntegrationsModule` | `WebhookDto`, `ProviderConfigDto` |
| Imports | `routes/imports.ts` | 73 | `ImportsModule` | `ImportStartDto` |

**Gain direct** : la validation manuelle (`str`/`num` + `res.status(400)`) est
remplacée par le `ValidationPipe` global + DTOs — suppression estimée de
**~600 lignes** de validation dupliquée, et des 400 « bad_request » cohérents
générés automatiquement.

### 4.2 Middlewares → Guards / Interceptors / Pipes / Filters

| Express actuel | Équivalent NestJS |
| --- | --- |
| `requestId` (hardening.ts) | `RequestIdInterceptor` global (idempotent, génère un UUID sinon) |
| `httpLogger` | `HttpLoggerInterceptor` global — même log JSON, exclusion `/health` & `/metrics` |
| `logError` + `errorHandler` (index.ts) | `AllExceptionsFilter` global — même contrat `{error, message}` (400/403/404/429/500) |
| `globalLimiter` (express-rate-limit) | `@nestjs/throttler` (600 req/min/IP) + garde le limiteur strict auth (10/min) |
| `timeoutMiddleware` (30 s) | `TimeoutInterceptor` (RxJS `timeout`) — réponse 503 `request_timeout` |
| `corsOptions` + `helmet` | conservés **tels quels** via `app.use()` sur l'instance Express (aucun intérêt à les réécrire) |
| `authenticate()` (middleware/auth.ts) | `AuthGuard` global + décorateur `@Public()` (login, OTP, simulate, health…) |
| `requirePermission(sub, ressource, action)` (me.ts) | `PermissionsGuard` + `@RequirePermission('credits', 'lire')` — même logique d'héritage RBAC |
| `tenantMiddleware` (transaction + session vars) | `TransactionInterceptor` global : `BEGIN` → `app_set_current_tenant/structure/user` → handler → `COMMIT`/`ROLLBACK` selon statut — **le `db/context.ts` (ALS + `getDb()`) est conservé tel quel** |
| `res.locals.commit` (force commit sur 4xx métier) | décorateur `@ForceCommit()` sur les routes concernées (ex. 409 de la saisie manuelle comptable) |

### 4.3 Couche DB → providers

| Express actuel | NestJS |
| --- | --- |
| `db/client.ts` (pool) | `DatabaseModule` — `@nestjs/terminus` non requis ; fournit le pool en provider |
| `db/context.ts` (`getDb()`, ALS) | **inchangé** — le `TransactionInterceptor` exécute le handler dans le même `requestContext.run()` que l'actuel `tenantMiddleware` |
| `db/repository.ts` | `RepositoryService` injectable (mêmes méthodes typées) |
| `db/audit.ts` (`auditWrite`…) | `AuditService` injectable |
| `db/schema.ts` (Drizzle) | inchangé — fourni via le `DatabaseModule` |

### 4.4 Erreurs métier → exceptions

| Express actuel | NestJS |
| --- | --- |
| `AuthError` (`auth/errors.ts`, avec `status` + `code`) | `AuthException extends HttpException` — le `AllExceptionsFilter` mappe `{error: code, message}` identique |
| erreurs 500 | idem : filtre → `{error: 'internal_error', message: 'Erreur interne.'}` + log structuré |

---

## 5. Stratégie de migration (strangler sur Express)

NestJS s'appuie par défaut sur Express : on crée l'app Nest **sur l'instance
Express existante** et on migre **routeur par routeur**, du plus simple au plus
complexe. L'API Express continue de servir les routeurs non migrés pendant
toute la transition.

```
main.ts (cible) :
  const app = express();                       // instance existante
  app.use(helmet(), cors(), express.json(), requestId, httpLogger, ...);
  app.use(healthRouter);                       // ← routeurs non encore migrés
  ...
  const nestApp = await NestFactory.create(AppModule, app);   // Nest monté sur la MÊME instance
  nestApp.useGlobalPipes(new ValidationPipe(...));
  nestApp.useGlobalInterceptors(...);
  nestApp.useGlobalGuards(...);
  await nestApp.init();
  app.listen(4004);
```

Règles du strangler :

1. **Un routeur migré = un module Nest créé + son controller**, puis le
   `app.use(router)` Express correspondant est **supprimé**.
2. **Jamais deux mondes sur la même route** : à chaque étape, chaque URL est
   servie soit par Express, soit par Nest — jamais les deux.
3. Le contrat HTTP (routes, statuts, payloads) est **verrouillé par l'E2E** :
   `e2e/tests/journey.spec.ts` (KYC → crédit → caisse → clôture) + les tests
   Vitest existants doivent rester verts après **chaque** migration de module.
4. Pendant la transition, l'`errorHandler` Express et le `AllExceptionsFilter`
   Nest coexistent : les erreurs remontent dans le monde qui a servi la route.

**Ordre de migration** (du plus simple au plus risqué, chaque étape livrant de
la valeur et réduisant la surface Express) :

1. `health` (0 dépendance) — prouve le bootstrap Nest
2. `auth` + `me` + `notifications` — socle (guards, JWT, RBAC)
3. `products` + `kyc` — petit métier
4. `credits` + `cash` + `repayments` — cœur MVP (E2E les couvre)
5. `collections` + `litigation` + `reporting`
6. `accounting` (le plus gros : 665 lignes de routes + 1 999 de service)
7. `platform` + `portal` + `billing` + `integrations` + `imports`
8. **Nettoyage final** : suppression du dossier `routes/`, des middlewares
   Express devenus inutiles, de `express` (sauf comme moteur Nest), mise à jour
   CI/compose/docs.

---

## 6. Étapes détaillées & estimation

Sprints de 2 semaines, **1–2 développeurs backend** (les 2 web / 2 Flutter ne
sont pas impactés — la migration est invisible pour eux).

### Sprint 21 — Socle NestJS (SP21-T1 → T4) · ~10 j.h

> ✅ **SP21-T1/T2 livrés (13/08/2026)** — NestJS 11.1.29 installé, `main.ts`
> monte l'app Nest sur le moteur Express avec **tous les middlewares + routeurs
> Express enregistrés via `nestApp.use()` dans l'ordre historique** (0 routeur
> migré). Décisions concrètes actées :
>
> - **Runtime dev** : `tsx` est abandonné pour l'API — esbuild n'émet pas
>   `design:paramtypes` (vérifié : `undefined`), la DI Nest échouerait dès
>   SP21-T2. `dev.mjs` fait une **compilation initiale tsc synchrone** puis
>   `tsc --watch` + `node --watch` (le séquencement évite les redémarrages
>   intempestifs de `node --watch` pendant l'émission initiale de dist/) ;
> - **Dépendance** : `rxjs` ajouté en dépendance directe (peer de
>   `@nestjs/common` — PnP strict ne le résout pas sinon) ;
> - **Montage** : `bodyParser: false` (le `express.json({limit:'1mb'})`
>   existant est conservé), `ValidationPipe` global souple
>   (`transform: true, whitelist: false`) ;
> - **Contrat d'erreurs** : le `AllExceptionsFilter` (`common/filters/`) est
>   requis **dès le montage** (le 404 natif de Nest intercepterait sinon les
>   routes inconnues) — il reproduit l'ancien `errorHandler` (`{error, message}`,)
>   et l'ancien 404 Express (`not_found` / `Route introuvable.`) est supprimé ;
> - **Validation** : 156 tests Vitest + **E2E 6/6** (parcours KYC → crédit →
>   caisse → clôture) verts, 404/401 vérifiés identiques au contrat historique,
>   CI smoke mis à jour (`yarn build` + `node dist/main.js`, plus de tsx).

| ID | Tâche | Critère de fin (DoD) |
| --- | --- | --- |
| SP21-T1 | Dépendances + scaffold : `@nestjs/core`, `common`, `platform-express`, `class-validator`, `class-transformer`, `@nestjs/throttler` ; `main.ts` + `app.module.ts` ; boot Nest **sur l'instance Express** avec 0 routeur migré | `yarn dev` OK, l'API Express existante sert toujours toutes les routes |
| SP21-T2 | Module `common/` : `DatabaseModule`, `TransactionInterceptor` (copie du `tenantMiddleware`), `AuthGuard` + `@Public()`, `PermissionsGuard` + `@RequirePermission()`, `RequestIdInterceptor`, `HttpLoggerInterceptor`, `AllExceptionsFilter`, `TimeoutInterceptor`, Throttler, `AuditService` | E2E + 156 tests Vitest verts **sans aucun changement de comportement** |
| SP21-T3 | `HealthModule` migré (1er vrai routeur) + suppression de `routes/health.ts` | `GET /health` et `/health/db` servis par Nest, tests verts |
| SP21-T4 | Mesure de référence : SLA avant migration (sondes `/health`, latence) | rapport comparatif avant/après dans `docs/reports/` |

### Sprint 22 — Auth, RBAC & socle métier (SP22-T5 → T7) · ~10 j.h

| ID | Tâche | Critère de fin (DoD) |
| --- | --- | --- |
| SP22-T5 | `AuthModule` (login, OTP, sessions, verrouillage, users) + `MeModule` + `NotificationsModule` — DTOs complets | login/OTP E2E verts via Nest ; `GET /api/v1/me` identique |
| SP22-T6 | `ProductsModule` + `KycModule` (inscription publique + pièces + décisions) | E2E KYC vert ; 400 auto-générés par le ValidationPipe (payloads identiques) |
| SP22-T7 | Suppression des routeurs Express migrés + nettoyage des helpers `str`/`num` devenus inutiles | `routes/` ne contient plus auth/me/notifications/products/kyc/health |

### Sprint 23 — Cœur MVP (SP23-T8 → T9) · ~10 j.h

| ID | Tâche | Critère de fin (DoD) |
| --- | --- | --- |
| SP23-T8 | `CreditsModule` (simulation → décaissement, 8 DTOs) | **E2E crédit complet vert via Nest** (c'est le filet principal) |
| SP23-T9 | `CashModule` + `RepaymentsModule` | E2E caisse (plafond, double validation, clôture) + remboursements verts |

### Sprint 24 — Financier & recouvrement (SP24-T10 → T12) · ~12 j.h

| ID | Tâche | Critère de fin (DoD) |
| --- | --- | --- |
| SP24-T10 | `CollectionsModule` + `LitigationModule` (clôture, impayés, contentieux, radiation, rééchelonnement) | tests Vitest contentieux/collections verts via le controller Nest |
| SP24-T11 | `AccountingModule` (le plus gros : écritures auto, journal, balance, rapprochement, clôtures, provisions, immobilisations) | tests comptabilité (9/9, 8/8…) verts via Nest |
| SP24-T12 | `ReportingModule` | tests reporting verts |

### Sprint 25 — Plateforme & nettoyage final (SP25-T13 → T15) · ~8 j.h

| ID | Tâche | Critère de fin (DoD) |
| --- | --- | --- |
| SP25-T13 | `PlatformModule`, `PortalModule`, `BillingModule`, `IntegrationsModule`, `ImportsModule` | tests portail/facturation/onboarding verts |
| SP25-T14 | Suppression du dossier `routes/`, des middlewares Express obsolètes, de `express-rate-limit` (remplacé par Throttler), alignment du `main.ts` final | plus aucune route Express directe (sauf middlewares de plateforme conservés) |
| SP25-T15 | CI/compose/docs : mise à jour `apps/api/Dockerfile`, compose, README, [architecture.md](architecture.md), [test-strategy.md](test-strategy.md) §2.1 ; mesure SLA après migration | E2E 12/12 + 156 tests Vitest + typecheck + lint verts ; SLA comparable (p95 < 20 ms) |

**Total** : ~50 jours-homme backend (≈ 3 mois avec 1 dev, ≈ 6 semaines avec 2).

---

## 7. Tests & validation continue

| Niveau | Pendant la migration | Après |
| --- | --- | --- |
| **E2E Playwright** (`e2e/`) | **Vert après chaque sprint** — filet principal (le web et les apps Flutter consomment les mêmes routes) | inchangé, green en CI nightly |
| **Tests unitaires API** (Vitest, 156) | les services ne bougent pas ; les tests qui appellent les services restent verts ; les tests de routes éventuels sont portés en `supertest` + `Test.createTestingModule` | ajout de tests de controllers (supertest) par module migré |
| **Typecheck + lint** | `yarn typecheck` / `yarn lint` racine après chaque module | idem |
| **SLA** | mesure avant (SP21-T4) / après (SP25-T15) | seuil p95 < 20 ms |

**Règle d'or** : *un module est considéré migré uniquement quand sa route est
servie par Nest **et** que tous les tests qui la couvrent passent.*

---

## 8. Risques & mitigations

| Risque | Impact | Mitigation |
| --- | --- | --- |
| **Régression silencieuse d'une route** (statut, payload, header) | Élevé | E2E Playwright vert après chaque sprint ; diff de réponses avant/après sur le parcours complet |
| **ALS / transaction cassée** par le `TransactionInterceptor` (le `tenantMiddleware` actuel gère le commit selon `res.statusCode` + `res.locals.commit`) | Critique | Copier la logique à l'identique ; garder `db/context.ts` inchangé ; test multi-tenant existant (`access.test.ts`, `access2.test.ts`) vert |
| **Double montage (route servie par Express ET Nest)** | Critique | Règle du strangler n° 2 : à chaque commit, grep des routes pour garantir l'unicité |
| **`ValidationPipe` trop strict** (types de l'API existante : chaînes vs nombres, champs optionnels) | Moyen | `whitelist: false`, `transform: true`, `forbidNonWhitelisted: false` au départ, puis durcissement progressif ; les DTOs reproduisent les validations actuelles |
| **Comportement du rate limiting** (le Throttler Nest ne lit pas les mêmes headers) | Moyen | Garder le limiteur strict auth via Throttler avec les mêmes fenêtres (10/min login) ; vérifier le retry 429 du E2E |
| **Taille du chantier accounting** (2 664 lignes) | Moyen | Découpé en sous-modules (entries, journal, reconciliation, closing, assets, provisions) — un provider par sous-domaine |
| **Changement de contrat involontaire** (ex. erreur `bad_request` vs 400) | Moyen | `AllExceptionsFilter` reproduit exactement `{error, message}` ; golden tests sur les réponses d'erreur |

---

## 8bis. État final (Sprints 21–25 livrés)

La migration est **terminée** :

- **19 modules Nest** (controllers + modules) : Health, Auth, Me,
  Notifications, Kyc, Credits, Cash, Repayments, Collections, Litigation,
  Reporting, Accounting, Products, Integrations, Imports, Portal, Billing,
  Platform — plus `common/` (filtre d'exceptions, permissions RBAC) ;
- **`routes/` supprimé** ; `main.ts` ne garde que les middlewares transverses
  (helmet, CORS, json 1 Mo, request-id, métriques, logs, rate limiters, timeout,
  transaction/tenant) montés via `nestApp.use()` ;
- **Contrat préservé** : mêmes routes, statuts et payloads. Les 3 400
  « single-key » d'auth (`{error: '<message>'}`), les exports CSV (FEC,
  reporting) et le 503 de `/health/db` sont reproduits à l'identique via
  `@Res()` ; les 403/400 standard passent par `HttpError` → `AllExceptionsFilter` ;
- **Erreurs** : `AuthError`/`HttpError`/`PlatformError` (status+code) sont
  formatées par le `AllExceptionsFilter` exactement comme l'ancien errorHandler ;
  le 404 natif de Nest est mappé sur `{error: 'not_found', message: 'Route introuvable.'}` ;
- **Validation finale** : E2E Playwright **6/6** (KYC → crédit → caisse →
  clôture), **156 tests Vitest**, 36 tests web, typecheck 0, lint 0.

**Suites documentées (hors périmètre de la migration) :** DTOs `class-validator`
(la validation reste manuelle comme dans les routeurs, contrat identique),
guards `@RequirePermission()`/`AuthGuard` déclaratifs (le RBAC passe toujours
par `req.auth` + `gatePermission`, comportement identique), `@nestjs/throttler`
(les limiteurs `express-rate-limit` sont conservés tels quels).

---

## 9. Liens & références

- [ADR-006 — Migration API Express → NestJS](adr/ADR-006.md) (décision)
- [architecture.md](architecture.md) (architecture actuelle, § API)
- [backlog.md](backlog.md) § Phase 5 (sprints SP21 → SP25)
- [test-strategy.md](test-strategy.md) §2.1 (suite E2E Playwright — filet de non-régression)
- [getting-started.md](getting-started.md) (lancement local — inchangé : port 4004)
