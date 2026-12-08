# Décisions de la phase 10 — plan ERP global

Document de décision pour la **phase 10** de [plan-erp-global.md](plan-erp-global.md)
(« Extensions » — dernière phase du plan). Même format que les documents des
phases précédentes.

Date : 29/11/2026.

Items : `ANA-P3-13`, `ANA-P3-14`, `PT-ANC-TRANSFERTS`, `PT-ANC-FACT`,
`BL-P6-V2`, `fin-G5`.

## DEC-P10-assurance — prime d'assurance au décaissement (ANA-P3-13, ANA-P3-14)

**Constat** : contrairement à ce que laissait craindre le backlog consolidé
(« la prime est peut-être seulement déduite du net décaissé, sans écriture
comptable »), le calcul et la comptabilisation étaient déjà réellement
implémentés — `disburseCredit` (`credits/service.ts`) calcule la prime sur
le produit (`insurances`/`product_fees`), l'écrit dans
`disbursements.insurance_premium`, et `postEntry` (`accounting/service.ts`,
`sourceType: 'disbursement'`) pose une écriture créditant le compte
d'attente SYSCOHADA `471000` du même montant — ni une simple déduction
d'affichage, ni un montant fictif.

**Ce qui manquait** : aucun test n'exerçait cette assertion précise (seul le
net décaissé, après déduction, était vérifié). Ajouté dans
[credits.test.ts](../apps/api/src/db/credits.test.ts) : la prime à 1 % de
500 000 (5 000) est relue depuis `disbursements` ET l'écriture au crédit de
`471000` est relue depuis `journal_lines`/`journal_entries` — les deux
doivent exister et correspondre.

**Décision de périmètre (déjà actée en phase antérieure, confirmée ici)** :
la prime reste créditée au compte de suspense générique `471000`, pas à un
compte de charge dédié (ex. `623000` « Primes d'assurance »). Créer un
nouveau compte SYSCOHADA est une décision de politique comptable, pas une
décision technique — hors autorité de cette session (même raisonnement que
`aml.seuil_declaration_especes`, phase 6). `ANA-P3-14` (assurance décès) ne
nomme pas un mécanisme distinct dans le code : c'est le même moteur
générique `insurances`/`product_fees`, paramétrable par produit — aucune
action séparée n'est nécessaire.

## DEC-P10-transferts — virements internes, transferts de caisse (PT-ANC-TRANSFERTS)

**Constat** : les transferts INTERNES (seuls concernés par ce plan — pas de
dépendance bancaire externe) sont déjà implémentés et testés :

- `transferBetweenRegisters` (`cash/service.ts`) — transfert entre caisses,
  `listTransfers` pour l'historique ;
- `transferBetweenAccounts` (`savings/service.ts`) — virement entre comptes
  d'épargne.

Aucun changement de code n'était nécessaire ; `yarn workspace @repo/api
test` couvre déjà ces deux chemins (`cash/registers.test.ts`,
`savings/savings.test.ts`).

**Virements externes (banque, interbancaire, SWIFT)** : explicitement
**écartés de cette phase**. Un virement externe réel exige une intégration
bancaire (API ou fichier d'échange SYGMA/GIM-UEMOA), des identifiants d'un
établissement partenaire, et une procédure de rapprochement que cette
session ne peut ni obtenir ni valider sans risque — simuler un « virement
externe » sans backend bancaire réel produirait une fonctionnalité qui a
l'air de marcher mais ne transfère aucun argent réel, le pire résultat
possible pour un module financier. Reporté explicitement (même traitement
que `BL-P6-V2` ci-dessous) : nécessite un partenaire bancaire identifié et
un accès à son environnement de test, hors du périmètre d'une session de
développement.

## DEC-P10-facturation — facturation plateforme réelle (PT-ANC-FACT)

**Constat** : le module `billing` (`apps/api/src/billing/service.ts`) était
documenté « LECTURE SEULE » dans son propre en-tête — `billing_invoices`,
`billing_line_items` et `billing_payments` existaient avec un schéma
utilisable et du RLS, mais seuls des fixtures de test y écrivaient. Le
module ne portait que la permission `facturation.lire` (seed `0012`).

**Décision** : implémenter une génération réelle, pas un ajout _ad hoc_ —

- **Permission** : nouvelle permission `facturation.creer` (migration
  [`0113_phase10_facturation_creer.sql`](../packages/database/migrations/0113_phase10_facturation_creer.sql)),
  accordée à `comptable` et `dg` — les deux rôles qui portent déjà
  `facturation.lire`. Capacité d'écriture séparée de la lecture, même
  convention que les autres modules (`comptabilite.creer` vs
  `comptabilite.lire`).
- **`generateMonthlyInvoice(period?)`** : facture le mois demandé (par
  défaut, le mois civil précédent — on facture un mois achevé) —
  abonnement fixe (nouvelle règle `facturation.abonnement_mensuel` dans
  [`rules/catalog.ts`](../apps/api/src/rules/catalog.ts), même mécanisme
  que `caisse.plafond_operation`/`aml.seuil_declaration_especes`) +
  consommation SMS/e-mail réellement envoyée ce mois-là (agrégée depuis
  `notification_deliveries`, même requête que `getConsumption()` existant).
  **Idempotent par période** : contrainte
  `uq_billing_invoices_period` (migration
  [`0114_phase10_billing_period_unique.sql`](../packages/database/migrations/0114_phase10_billing_period_unique.sql))
  - `INSERT ... ON CONFLICT (period) DO NOTHING` — un second appel sur le
    même mois renvoie la facture déjà générée au lieu de la dupliquer (même
    garantie que `uq_repayments_client_uuid`, phases 7/8 : la contrainte
    UNIQUE est la preuve d'idempotence, jamais une vérification préalable
    qui laisserait une fenêtre de course).
- **`recordInvoicePayment(invoiceId, …)`** : écrit dans `billing_payments`
  (table déjà présente, migration `0016`, jamais écrite en production),
  recalcule `amount_paid`/`status` (`emise` → `partielle` → `payee`),
  refuse un règlement qui dépasserait le solde restant.
- Routes : `POST /api/v1/billing/invoices/generate` et
  `POST /api/v1/billing/invoices/:id/payments`, gate `facturation.creer`.
- Pas d'UI dédiée ajoutée : le module `facturation` n'a pas d'écran web
  actuellement (`/bo/facturation` existe dans le menu mais n'a pas été
  audité dans cette phase) — hors périmètre de ce point, qui porte sur le
  calcul et l'écriture, pas sur l'écran. Tests :
  [`billing/service.test.ts`](../apps/api/src/billing/service.test.ts)
  (8 tests : génération, idempotence, règlement partiel puis total,
  refus de dépassement).

## DEC-P10-theme — thème par IMF, logo et couleur à l'exécution (fin-G5)

**Constat** : `tokens.css` documentait déjà l'intention (« white-label sans
code : surchargez `--brand-*` sur n'importe quel conteneur ») mais rien ne
posait ces variables à l'exécution. Pire : **deux** mécanismes de marque
coexistaient sans qu'aucun ne soit branché bout en bout —

1. colonnes dédiées `operator.logo_url`/`.primary_color` (migration
   `0046`), avec un formulaire RÉEL et déjà fonctionnel sur
   `/bo/parametrage` (`PUT /api/v1/tenant`) ;
2. un champ JSONB `operator.config.branding` (`displayName`/`logoUrl`/
   `primaryColor`/`secondaryColor`), exposé par `PATCH
/api/v1/portal/branding` (`portal/service.ts`), testé unitairement,
   mais **sans aucun consommateur UI**.

**Décision de canonicité** : le mécanisme (1), **colonnes dédiées**, devient
canonique — il a déjà un formulaire d'édition réel, et ses colonnes
couvrent en plus `logoDarkUrl`/`faviconUrl` que (2) n'a pas. Le champ
`config.branding` (2) est **documenté comme non consommé par l'UI, à ne pas
étendre** (commentaire laissé en l'état dans `portal/service.ts` ; code non
supprimé pour ne pas casser son test existant sans nécessité — un futur
nettoyage pourra le retirer une fois confirmé qu'aucun client API externe
ne s'en sert).

**Application à l'exécution** :

- `GET /api/v1/me` (accessible à **tout** utilisateur authentifié — pas
  seulement aux porteurs de `parametrage.lire`, contrairement à `GET
/api/v1/tenant` : la marque doit s'afficher pour un caissier comme pour
  un `dg`) renvoie désormais `operator.logoUrl`/`operator.primaryColor`
  (`me/me.controller.ts`, `operatorInfo()`).
- `apps/web/src/lib/theme.ts` : `generateBrandRamp(hex)` dérive les 11
  paliers `--brand-50` → `--brand-950` + `--brand-soft` d'une seule couleur
  hex (conversion HSL, courbe de luminosité fixe, teinte et saturation de
  base conservées) ; `applyBrandColor(hex)` les pose en inline sur
  `<html>` (prime sur `tokens.css` sans le modifier), ou les retire si
  `hex` est absent/invalide — restaurant le vert malachite par défaut.
- `AuthGate` appelle `applyBrandColor(me.operator?.primaryColor ?? null)`
  à chaque résolution de session (réel, démo et repli démo) : le thème se
  pose ou se réinitialise avec la session, jamais un résidu d'une session
  précédente.
- Le logo : `Sidebar` affiche `<img src={logoUrl}>` à la place du
  monogramme « A » par défaut quand `operator.logoUrl` est renseigné
  (prop enfilée `AppShell` → `BoShell` → session).

**Limite documentée, acceptée** : `generateBrandRamp` ne garantit **aucun**
contraste WCAG pour une couleur arbitraire — c'est mathématiquement
impossible à garantir pour une teinte choisie librement par l'opérateur
(contrairement à la rampe par défaut, calibrée et commentée dans
`tokens.css`). C'est une rampe de luminosité plausible, pas une preuve
d'accessibilité. Un opérateur qui choisit une couleur très claire ou très
saturée peut obtenir un contraste insuffisant sur les boutons/badges
accentués — non vérifié automatiquement dans cette phase. Tests :
[`lib/theme.test.ts`](../apps/web/src/lib/theme.test.ts) (ramp valide pour
hex 3 et 6 chiffres, teinte cohérente à chaque palier, application et
retrait des variables CSS).

## DEC-P10-bceao — ratios prudentiels BCEAO (BL-P6-V2)

**Décision existante confirmée, non rouverte** : `docs/reporting.md`
documente déjà « Ratios prudentiels en v2 — décision actée ». Cette phase
ne revient pas sur cette décision : implémenter un moteur de ratios
prudentiels BCEAO (liquidité, solvabilité, division des risques) sans
référentiel réglementaire confirmé (`ANA-VAL-1`/`ANA-REG-recueil`, toujours
introuvables — point 12 de la liste de vérification de
[plan-erp-global.md](plan-erp-global.md) §5) produirait des ratios dont la
formule n'est pas garantie exacte — pire que ne pas les afficher du tout
pour un chiffre qu'un régulateur pourrait lire. `BL-P6-V2` reste donc
différé jusqu'à confirmation du texte réglementaire applicable.

## Validation

`yarn lint`, `yarn typecheck`, `yarn build`, `yarn workspace @repo/api test`
(50 fichiers, 430 tests) et `yarn workspace @repo/web test` (30 fichiers,
119 tests) sont tous verts après cette phase.

## Conclusion — fin du plan ERP global

La phase 10 était la dernière des dix phases de
[plan-erp-global.md](plan-erp-global.md). Chaque phase a reçu un document
de décision ([phase 1](decisions-phase1.md) → phase 10, ce document) et une
note de complétion dans le plan lui-même. Ce qui reste explicitement hors
périmètre à l'issue des dix phases (virements externes, ratios BCEAO v2,
console plateforme `/pf`, multi-devise/multi-langue hors XOF/français) est
documenté phase par phase, pas silencieusement abandonné — chaque report a
sa raison (dépendance externe non disponible, décision de politique hors
autorité technique, ou décision produit déjà actée ailleurs).
