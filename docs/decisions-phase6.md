# Décisions de la phase 6 — plan ERP global

Document de décision pour la **phase 6** de [plan-erp-global.md](plan-erp-global.md)
(« Conformité BCEAO et RGPD »). Même format que les documents des phases
précédentes.

Date : 29/11/2026.

## Méthode

`docs/plan-conformite.md` liste les constats d'un audit antérieur. Comme pour les
phases précédentes, chaque constat a été **re-vérifié contre le code actuel** avant
d'agir — plusieurs étaient encore valides tels quels, aucun n'a été pris pour acquis.

## DEC-P6-gel-partage — Le gel des avoirs n'était gardé que sur l'épargne

**Constat** : `requireNotFrozen` (blocage d'un client `aml_status = 'gel'`) n'existait
qu'en local dans `savings/service.ts`. Un client gelé **après** l'octroi d'un crédit ou
l'ouverture d'une opération de caisse pouvait toujours être décaissé ou recevoir un
décaissement de crédit — seules les routes KYC (décision, conversion) et l'épargne
étaient gardées.

**Décision** : garde-fou extrait vers [`common/aml-guard.ts`](../apps/api/src/common/aml-guard.ts),
partagé par `savings/`, `credits/` (`disburseCredit`, juste avant la vérification OTP)
et `cash/` (`recordCashOperation`, uniquement pour un `type = 'decaissement'`). Choix
**délibérément asymétrique** : un encaissement (l'argent qui ENTRE — remboursement,
dépôt) reste accepté sous gel, puisque l'institution n'a aucune raison de refuser de
réduire la créance d'un client gelé ; seul l'argent qui SORT vers le client est bloqué.
Testé : [`db/credits.test.ts`](../apps/api/src/db/credits.test.ts) (décaissement de
crédit refusé après octroi) et
[`cash/registers.test.ts`](../apps/api/src/cash/registers.test.ts) (décaissement de
caisse refusé).

## DEC-P6-consentement — Aucune table de consentement n'existait

**Constat** : `loan_applications.consent_version`/`.consent_at` existent depuis la
migration 0001 mais ne sont ni lus ni écrits par le code applicatif — purement
décoratifs. Aucune trace d'un consentement RGPD réellement recueilli, nulle part.

**Décision** : nouvelle table [`client_consents`](../packages/database/migrations/0105_client_consents.sql)
(`purpose`/`legal_basis` en VARCHAR libres, pas en ENUM — la qualification exacte au
sens de la loi 2024-016 est une décision de conformité/juridique, pas technique).
Alimentée à **l'unique point de collecte directe auprès de la personne** : l'inscription
en ligne publique (`POST /api/v1/prospects`), où `consentVersion` est désormais
**obligatoire** (400 sinon, contrôlé au niveau du contrôleur HTTP, pas du service — voir
plus bas). Également alimentée (facultativement) à la soumission d'une demande de
crédit, qui réutilise les champs `loan_applications.consent_*` déjà présents.

**Pourquoi au contrôleur et pas au service** : `registerProspect()` est aussi appelé en
interne (ouverture de dossier au guichet par un agent — pas une collecte directe, le
consentement RGPD ne s'y applique pas de la même façon) et par ~10 tests d'intégration
directs (`db/kyc.test.ts`) qui n'ont jamais passé `consentVersion`. Exiger le champ dans
le service aurait cassé tous ces appels pour une raison étrangère à ce qu'ils testent.
Le contrôleur, qui ne reçoit QUE la route publique d'inscription en ligne, est le bon
endroit pour cette validation de forme HTTP.

**Important, légal** : le consentement **n'est pas** la base légale du traitement
LCB-FT (loi 2024-016 art. 61) — `legal_basis` vaut `'consentement'` pour la finalité
`collecte_donnees`, jamais pour un traitement anti-blanchiment, qui a sa propre base
légale (obligation légale). Ce champ libre laisse cette distinction au DPO/juriste
plutôt que de la figer dans un ENUM.

## DEC-P6-aml-declaration — `aml_alerts`/`aml_declarations` n'étaient jamais alimentées

**Constat** : l'ENUM `aml_alert_type` existe, `reporting/service.ts` LIT déjà ces deux
tables (rapport réglementaire), mais **aucun code applicatif n'y écrivait jamais** —
confirmé par grep, pas seulement par la documentation.

**Décision** : `cash/service.ts`, `recordCashOperation` — toute opération de caisse
rattachée à un client (`clientId` renseigné) dont le montant atteint un seuil configuré
crée une `aml_alerts` (type `'operation_anormale'`, l'ENUM n'a pas de valeur dédiée
« opération en espèces ») puis la `aml_declarations` qui s'y rattache
(`declared_to = 'CENTIF'`). Seuil introduit comme **nouvelle règle métier**
(`aml.seuil_declaration_especes`, réutilise le moteur de règles de la phase 5), valeur
par défaut **5 000 000 FCFA documentée comme PLACEHOLDER** — même posture que
`ANA-VAL-1` (phase 1, toujours non résolu) : le vrai seuil réglementaire BCEAO/CENTIF
n'a jamais été confirmé dans ce chantier. `aml_alerts`/`aml_declarations` restent hors
du schéma Drizzle (tables historiques jamais portées) : écriture en SQL direct, comme
leur lecture dans `reporting/service.ts`. Testé dans `cash/registers.test.ts`.

## DEC-P6-revue-renforcee — Vigilance renforcée/PPE : aucune confirmation exigée, aucun moyen de classer

**Constat** : `clients.aml_status` accepte `'vigilance_renforcee'`/`'ppe'` depuis la
migration 0001, mais (a) `decideKyc` les traitait comme n'importe quel statut — aucune
diligence supplémentaire n'était jamais exigée pour valider un dossier à risque élevé,
et (b) **aucune route applicative** ne permettait de classer un client dans ces
catégories — seul le SQL direct (dans les tests) le faisait.

**Décision** :

- `decideKyc` exige désormais `enhancedReviewConfirmed: true` pour valider un dossier
  `vigilance_renforcee`/`ppe` (422 `enhanced_review_required` sinon) — une confirmation
  explicite que l'agent a appliqué la vigilance renforcée (origine des fonds,
  bénéficiaire effectif), pas une case cochée par défaut.
- Nouvelle fonction `classifyAmlStatus` + route `POST /api/v1/clients/:id/aml`
  (`clients.approuver`, même niveau d'habilitation que la décision KYC) : motif
  **obligatoire** (opposable, comme le refus KYC), toujours tracé dans l'audit.
- Le test préexistant `db/kyc.test.ts` C-04 (« l'historique KYC enregistre le statut
  LCB-FT réel ») appelait `decideKyc({decision:'valide'})` sans confirmation sur un
  client `vigilance_renforcee` et s'attendait à un succès — **mis à jour
  délibérément** : il vérifie maintenant le rejet SANS confirmation, puis le succès
  AVEC `enhancedReviewConfirmed: true`.

## DEC-P6-fin-relation — `relationship_end` ne se renseignait qu'à la clôture d'un contentieux

**Constat** : `collections/litigation.ts` est le SEUL point du code qui renseigne
`clients.relationship_end`. Un client sans aucun produit actif, jamais passé par un
contentieux, ne voyait jamais sa relation marquée comme terminée — bloquant de fait
le départ du compteur de rétention LCB-FT (5 ans).

**Décision** : ajouté à la tâche d'entretien périodique existante
(`maintenance/maintenance.service.ts`, déjà exécutée à intervalle régulier sous verrou
consultatif) plutôt qu'à chaque flux de clôture individuel (épargne, crédit, tontine) —
un seul endroit à maintenir, robuste aux flux de clôture qui apparaîtront plus tard.
Un client `status = 'client'` sans compte d'épargne actif, contrat en cours
(`actif`/`impaye`/`contentieux`), adhésion tontine active ni demande de crédit en
instance est considéré hors relation ; `relationship_end = CURRENT_DATE` lui est posé.

## DEC-P6-anonymisation — Anonymisation à l'échéance des 5 ans

**Constat** : critère de sortie explicite (« anonymisation à l'échéance ») — aucun
mécanisme n'existait, et `clients` n'avait même pas de colonne pour tracer un passage
d'anonymisation.

**Décision** : nouvelle colonne `clients.anonymized_at` (migration 0106) + logique dans
la même tâche d'entretien périodique. Un client dont `relationship_end` date de plus de
5 ans (loi 2024-016 art. 33) et qui n'est **pas** sous gel (`aml_status <> 'gel'`) voit
`first_name`/`last_name`/`legal_name`/`phone`/`email` effacés (remplacés par des valeurs
neutres ou `NULL`) et `anonymized_at` posé — idempotent (`WHERE anonymized_at IS NULL`).
**Exclusion volontaire du gel** : une enquête ou un contentieux en cours prime sur le
délai de rétention, le gel n'étant jamais levé silencieusement par un job planifié.
**Portée volontairement limitée** : seules les données d'identification de `clients`
sont anonymisées — les pièces jointes (`client_documents.storage_ref`), les écritures
comptables et les traces d'audit ne le sont pas dans cette passe (nécessaire à
l'intégrité comptable et à la preuve LCB-FT elle-même) ; documenté comme limitation,
pas comme un oubli.

## DEC-P6-export-rgpd — Export des données personnelles (portabilité)

**Constat** : aucun mécanisme d'export n'existait. `app_client_portfolio` (phase
antérieure, migration 0102) ne couvre que le portefeuille financier (contrats,
échéances, épargne) — pas les données personnelles RGPD au sens large (profil complet,
consentements, pièces, historique de décision KYC).

**Décision** : nouvelle fonction SQL `app_client_export` (migration 0107,
`SECURITY DEFINER` — même patron que `app_client_portfolio`) + route
`GET /api/v1/client/me/export`, accessible au client **lui-même** depuis sa session
self-service existante (même jeton que `GET /api/v1/client/me`). Agrège profil,
consentements, pièces (métadonnées seulement — pas les fichiers eux-mêmes), historique
des décisions KYC et portefeuille financier (en réutilisant `app_client_portfolio`
plutôt qu'en dupliquant sa logique).

## Hors périmètre de cette phase, documenté (audité, pas corrigé)

- **Registre des traitements/sous-traitants, page d'administration.** Investigué : il
  n'existe aujourd'hui aucune donnée réelle de sous-traitant dans ce dépôt (pas
  d'intégration de paiement/SMS en production confirmée avec un contrat de
  sous-traitance documenté) — construire un écran d'administration pour une table vide
  n'apporte rien de vérifiable. Reporté à la phase où un sous-traitant réel existera.
- **Revue KYC périodique planifiée.** Exige une décision produit préalable (quel
  intervalle ? par profil de risque ou uniforme ?) qu'aucun document de ce dépôt ne
  tranche. Non implémenté faute de cette décision — un intervalle arbitraire aurait été
  une invention, pas une conformité.
- **Validation du rapport réglementaire SFD/BCEAO contre la référence.** Toujours
  bloqué sur `ANA-VAL-1` (phase 1) : aucun document de référence BCEAO n'a été fourni
  dans ce dépôt pour valider le format contre lui. Le rapport (`reporting/service.ts`)
  existe et produit des chiffres cohérents avec les données ; sa conformité AU FORMAT
  BCEAO exact reste non vérifiée.
- **Politique de rétention du journal d'audit (`audit_log`).** Décision prise, non
  codée : conservation **indéfinie**, jamais de purge automatique. `audit_log` est une
  preuve de conformité (LCB-FT, BCEAO) autant qu'un outil de sécurité interne — le
  purger sur une politique de rétention à durée fixe irait à l'encontre de son rôle. Si
  une contrainte de volumétrie apparaît un jour, elle devra être traitée par archivage
  (export froid), jamais par suppression.

## Validation

`yarn lint`, `yarn typecheck`, `yarn build` passent. `yarn workspace @repo/api test` :
47 fichiers, 399 tests, tous verts (8 nouveaux tests pour cette phase : gel-guard crédit
et caisse, entretien — fin de relation/anonymisation ×3, classification AML manuelle,
export RGPD). Migrations 0105 à 0107 appliquées sur `asuka` (dev) et `asuka_test`.
