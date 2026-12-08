// Service Crédits — Sprint 5–6 (US-C-12 → 28).
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les SELECT/INSERT/UPDATE sur les tables scopées tenant (42501).
import { and, eq, sql } from 'drizzle-orm';

import { postDisbursementEntry } from '../accounting/service.js';
import { verifyOtp } from '../auth/service.js';
import { requireNotFrozen } from '../common/aml-guard.js';
import { notifyClient } from '../common/notify-client.js';
import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';
import {
  clientConsents,
  loanApplicationGuarantees,
  productFees,
  productParameters,
  products,
} from '../db/schema.js';
import { HttpError } from '../http-errors.js';

import {
  assertGroupForApplication,
  assertWithinDelegation,
  recordApplicationEvent,
} from './events.js';
import { computeTeg } from './teg.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Lit un paramètre produit (montant_min, taux, echeances, epargne-prealable…). */
async function getProductParam(
  productId: string,
  key: string
): Promise<Record<string, unknown> | null> {
  const db = getDb();
  // Filtre sur la clé DANS la requête. La version précédente faisait
  // `.where(productId).limit(1)` puis comparait `row[0].key` à `key` : sans tri,
  // PostgreSQL renvoie un ordre de lignes non garanti — la simulation lisait
  // donc n'importe quel paramètre et en concluait « absent ». Résultat :
  // taux à 0, mensualité sans intérêts, échéancier faux (US-C-12).
  const row = await db
    .select()
    .from(productParameters)
    .where(and(eq(productParameters.productId, productId), eq(productParameters.key, key)))
    .limit(1);
  const found = row[0];
  return found ? (found.value as Record<string, unknown>) : null;
}

/** Valeur numérique d'un paramètre produit : nombre brut ou objet { v | valeur | value }. */
function paramNumber(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    for (const k of ['v', 'valeur', 'value']) {
      const n = Number(o[k]);
      if (o[k] !== undefined && o[k] !== null && Number.isFinite(n)) return n;
    }
  }
  return fallback;
}

/** Bornes montant / durée du produit (paramètres montant_min/max, duree_min/max). */
export async function assertWithinProductBounds(
  productId: string,
  amount: number,
  duration: number
): Promise<void> {
  const min = paramNumber(await getProductParam(productId, 'montant_min'), 0);
  const max = paramNumber(await getProductParam(productId, 'montant_max'), Infinity);
  const dMin = paramNumber(await getProductParam(productId, 'duree_min'), 1);
  const dMax = paramNumber(await getProductParam(productId, 'duree_max'), 60);
  if (amount < min || amount > max) {
    throw new HttpError(`Montant hors bornes du produit (${min} – ${max}).`, 422, 'out_of_bounds');
  }
  if (duration < dMin || duration > dMax) {
    throw new HttpError(`Durée hors bornes du produit (${dMin} – ${dMax}).`, 422, 'out_of_bounds');
  }
}

/** Arrondi monétaire standard (FCFA → 0 décimale, convention socle). */
function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------------
// US-C-12 — Simulation (aucune demande créée)
// ---------------------------------------------------------------------------
export interface SimulateInput {
  productId: string;
  amount: number;
  duration: number; // mois
}

export interface SimulateResult {
  productId: string;
  productCode: string;
  productName: string;
  amount: number;
  duration: number;
  annualRate: number;
  monthlyRate: number;
  fees: { type: string; label: string; amount: number }[];
  totalFees: number;
  totalInterest: number;
  totalRepayable: number;
  monthlyPayment: number;
  schedule: { n: number; dueDate: Date; principal: number; interest: number; total: number }[];
  teg: number;
  // Phase 7 (RG-Q4-SIM) : `computeTeg` (teg.ts) annualise déjà le taux
  // périodique par composition — c'est la définition même du TAEG (taux
  // ANNUEL effectif global), pas une notion distincte du TEG ici. Exposé
  // sous les deux noms plutôt que recalculé en double : le client (et tout
  // consommateur attendant `taeg`, terminologie la plus répandue côté
  // réglementation UMOA/CEMAC) lit la même valeur que `teg`.
  taeg: number;
  indicative: boolean;
}

export async function simulateCredit(input: SimulateInput): Promise<SimulateResult> {
  const db = getDb();
  const productRows = await db
    .select()
    .from(products)
    .where(eq(products.id, input.productId))
    .limit(1);
  const product = productRows[0];
  if (!product) throw new HttpError('Produit inconnu.', 404, 'not_found');

  const min = paramNumber(await getProductParam(product.id, 'montant_min'), 0);
  const max = paramNumber(await getProductParam(product.id, 'montant_max'), Infinity);
  const dureeMin = paramNumber(await getProductParam(product.id, 'duree_min'), 1);
  const dureeMax = paramNumber(await getProductParam(product.id, 'duree_max'), 60);
  if (input.amount < min || input.amount > max) {
    throw new HttpError(`Montant hors bornes du produit (${min} – ${max}).`, 422, 'out_of_bounds');
  }
  if (input.duration < dureeMin || input.duration > dureeMax) {
    throw new HttpError(
      `Durée hors bornes du produit (${dureeMin} – ${dureeMax}).`,
      422,
      'out_of_bounds'
    );
  }

  const taux = (await getProductParam(product.id, 'taux')) ?? { valeur: 0 };
  const annualRate = Number((taux as { valeur?: number }).valeur ?? 0);
  const monthlyRate = annualRate / 100 / 12;
  const amortissement =
    ((await getProductParam(product.id, 'echeances')) as { amortissement?: string } | null)
      ?.amortissement ?? 'constant';

  // Frais (product_fees : dossier %, assurance %)
  const fees = await db.select().from(productFees).where(eq(productFees.productId, product.id));
  const feeAmounts = fees.map(f => {
    const value = Number(f.value);
    const amount = f.mode === 'pourcentage' ? (input.amount * value) / 100 : value;
    return { type: f.feeType, label: f.feeType, amount: roundMoney(amount) };
  });
  const totalFees = roundMoney(feeAmounts.reduce((s, f) => s + f.amount, 0));

  // Échéancier
  const schedule: SimulateResult['schedule'] = [];
  const capital = input.amount;
  if (amortissement === 'infine') {
    for (let n = 1; n <= input.duration; n++) {
      const interest = roundMoney(capital * monthlyRate);
      schedule.push({
        n,
        dueDate: new Date(Date.now() + n * 30 * 86400000),
        principal: n === input.duration ? capital : 0,
        interest,
        total: roundMoney((n === input.duration ? capital : 0) + interest),
      });
    }
  } else {
    const principalShare = roundMoney(capital / input.duration);
    let remaining = capital;
    for (let n = 1; n <= input.duration; n++) {
      const interest = roundMoney(remaining * monthlyRate);
      const principal = n === input.duration ? roundMoney(remaining) : principalShare;
      remaining = roundMoney(remaining - principal);
      schedule.push({
        n,
        dueDate: new Date(Date.now() + n * 30 * 86400000),
        principal,
        interest,
        total: roundMoney(principal + interest),
      });
    }
  }

  const totalInterest = roundMoney(schedule.reduce((s, e) => s + e.interest, 0));
  const totalRepayable = roundMoney(capital + totalInterest + totalFees);
  const monthlyPayment = roundMoney(totalRepayable / input.duration);
  // Méthode actuarielle (DEC-TEG) : les frais sont prélevés à l'avance, donc
  // déduits du capital effectivement reçu par le client pour le calcul du
  // coût réel — voir teg.ts pour la justification complète.
  const netDisbursed = roundMoney(capital - totalFees);
  const teg = computeTeg(netDisbursed, schedule, 12);

  return {
    productId: product.id,
    productCode: product.code,
    productName: product.name,
    amount: input.amount,
    duration: input.duration,
    annualRate,
    monthlyRate: roundMoney(monthlyRate * 100),
    fees: feeAmounts,
    totalFees,
    totalInterest,
    totalRepayable,
    monthlyPayment,
    schedule,
    teg,
    taeg: teg,
    indicative: true,
  };
}

// ---------------------------------------------------------------------------
// US-C-13 — Déposer une demande de crédit
// ---------------------------------------------------------------------------
export interface SubmitApplicationInput {
  clientId: string;
  productId: string;
  amount: number;
  duration: number;
  consentVersion: string;
  /** Crédit de groupe : obligatoire pour un produit `credit_groupe` (migration 0075). */
  groupId?: string;
  /** Enregistre un brouillon (pas de contrôle d'éligibilité, soumission ultérieure). */
  draft?: boolean;
}

/** Règle partagée (US-C-06/13) : toute action sensible exige KYC validé + pièce à jour. */
export async function assertClientEligible(clientId: string): Promise<void> {
  const db = getDb();
  const rows = await db.execute<Record<string, unknown>>(sql`
    SELECT c.kyc_status,
           EXISTS (SELECT 1 FROM client_documents d
                   WHERE d.client_id = c.id
                     AND d.document_type IN ('piece_identite', 'cni', 'passeport')
                     AND d.status = 'valide' AND d.valid_until > now()) AS id_valid
    FROM clients c WHERE c.id = ${clientId}
  `);
  const row = rows.rows[0];
  if (!row || row.kyc_status !== 'valide' || !row.id_valid) {
    throw new HttpError(
      row && row.kyc_status !== 'valide'
        ? "KYC non validé : la demande est bloquée tant que le dossier n'est pas approuvé."
        : "Pièce d'identité manquante ou expirée : renouvelez votre pièce avant de soumettre (US-C-06/13).",
      422,
      'eligibility_failed'
    );
  }
}

export async function submitApplication(
  input: SubmitApplicationInput
): Promise<{ id: string; status: string }> {
  const db = getDb();
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new HttpError('Montant invalide.', 400, 'bad_request');
  }
  if (!Number.isInteger(input.duration) || input.duration <= 0) {
    throw new HttpError('Durée invalide (mois, entier positif).', 400, 'bad_request');
  }
  const clientRows = await db.execute(
    sql`SELECT 1 FROM clients WHERE id = ${input.clientId}::uuid`
  );
  if (clientRows.rows.length === 0) throw new HttpError('Client inconnu.', 404, 'not_found');
  const { productStatus } = await assertGroupForApplication({
    productId: input.productId,
    clientId: input.clientId,
    groupId: input.groupId,
  });
  if (productStatus !== 'actif') {
    throw new HttpError(
      "Ce produit n'est pas actif : demande impossible.",
      422,
      'product_inactive'
    );
  }
  await assertWithinProductBounds(input.productId, input.amount, input.duration);
  if (!input.draft) {
    await assertClientEligible(input.clientId);
    // Phase 7 (fin-B4) : avant cette phase, `submitApplication` ne faisait
    // AUCUN contrôle AML (seul `disburseCredit` l'appelait) ni AUCUN
    // contrôle de doublon — un client pouvait avoir N demandes actives en
    // parallèle sur le même produit sans qu'aucune règle ne l'empêche.
    await requireNotFrozen(input.clientId);
    // Une demande 'approuvee' dont le contrat est déjà cloture/radie ne
    // bloque plus un nouvel emprunt (BUG B25, campagne de recette) :
    // `loan_applications.status` ne quitte jamais 'approuvee' après
    // l'octroi (seul `contracts.status` avance), donc sans cette
    // exclusion un client ne pouvait plus jamais réemprunter sur le même
    // produit une fois son 1er crédit intégralement remboursé.
    const duplicate = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM loan_applications la
      WHERE la.client_id = ${input.clientId}::uuid
        AND la.product_id = ${input.productId}::uuid
        AND (
          la.status IN ('soumise', 'en_evaluation', 'en_comite')
          OR (la.status = 'approuvee' AND NOT EXISTS (
            SELECT 1 FROM contracts c
            WHERE c.application_id = la.id AND c.status IN ('cloture', 'radie')
          ))
        )
    `);
    if (duplicate.rows[0].n > 0) {
      throw new HttpError(
        'Une demande est déjà en cours pour ce client sur ce produit (doublon).',
        409,
        'duplicate_application'
      );
    }
  }

  const status = input.draft ? 'brouillon' : 'soumise';
  const now = new Date();
  // Prisma comme avant (ligne visible des autres services Prisma de la même requête) ;
  // groupe et auteur sont posés ensuite par Drizzle (colonnes hors modèle Prisma).
  const app = await getPrisma().loanApplication.create({
    data: {
      clientId: input.clientId,
      productId: input.productId,
      amountRequested: String(input.amount),
      duration: input.duration,
      status,
      consentVersion: input.consentVersion,
      consentAt: input.draft ? null : now,
      submittedAt: input.draft ? null : now,
      preQualification: { indicative: true } as never,
    },
    select: { id: true, status: true },
  });
  if (input.groupId) {
    // Prisma (autocommit) et non Drizzle : un UPDATE Drizzle poserait un verrou de ligne
    // tenu jusqu'à la fin de la transaction, et bloquerait les UPDATE Prisma suivants.
    await getPrisma().$executeRaw`
      UPDATE loan_applications SET group_id = ${input.groupId}::uuid WHERE id = ${app.id}::uuid`;
  }
  // RGPD (phase 6) : `loan_applications.consent_version/consent_at` étaient
  // décoratifs (jamais exploités ailleurs) — tracés désormais dans
  // `client_consents` comme toute autre collecte. Seulement à la soumission
  // réelle (pas un brouillon, qui n'engage encore rien).
  if (!input.draft) {
    await getDb().insert(clientConsents).values({
      clientId: input.clientId,
      purpose: 'instruction_dossier_credit',
      legalBasis: 'execution_contrat',
      version: input.consentVersion,
      granted: true,
    });
  }
  await recordApplicationEvent({
    applicationId: app.id,
    kind: input.draft ? 'brouillon' : 'soumise',
    toStatus: status,
    payload: { amount: input.amount, duration: input.duration, groupId: input.groupId ?? null },
  });
  await auditWrite({ entityType: 'loan_applications', entityId: app.id, action: 'created' });
  return { id: app.id, status: app.status };
}

// ---------------------------------------------------------------------------
// US-C-18/19 — Évaluation du dossier (capacité, RND, 5 C)
// ---------------------------------------------------------------------------
export interface EvaluateInput {
  applicationId: string;
  monthlyIncome: number;
  monthlyExpenses: number;
  fiveC: Record<string, unknown>;
  recommendation?: 'favorable' | 'reserve' | 'defavorable';
  justification?: string;
}

export interface EvaluateResult {
  rnd: number;
  debtRatio: number;
  capacity: number;
  recommended: boolean;
  recommendation: string;
  indicative: boolean;
}

export async function evaluateApplication(input: EvaluateInput): Promise<EvaluateResult> {
  const prisma = getPrisma();
  const app = await prisma.loanApplication.findUnique({
    where: { id: input.applicationId },
  });
  if (!app) throw new HttpError('Demande inconnue.', 404, 'not_found');
  if (app.status !== 'en_evaluation' && app.status !== 'soumise') {
    throw new HttpError(
      `Évaluation impossible au statut « ${app.status} ».`,
      409,
      'invalid_status'
    );
  }

  const rnd = roundMoney(input.monthlyIncome - input.monthlyExpenses);
  const debtRatio = roundMoney((input.monthlyExpenses / Math.max(input.monthlyIncome, 1)) * 100);
  const capacity = roundMoney(rnd * 0.5);
  const recommended =
    (input.recommendation ?? 'reserve') === 'favorable' ||
    (input.recommendation === undefined && debtRatio <= 50 && capacity > 0);

  // Versionnement : chaque évaluation produit une ligne
  const current = await prisma.loanEvaluation.findFirst({
    where: { applicationId: input.applicationId },
    orderBy: { version: 'desc' },
    select: { version: true },
  });
  const nextVersion = (current?.version ?? 0) + 1;
  await prisma.loanEvaluation.create({
    data: {
      applicationId: input.applicationId,
      version: nextVersion,
      monthlyIncome: String(input.monthlyIncome),
      monthlyExpenses: String(input.monthlyExpenses),
      rnd: String(rnd),
      debtRatio: String(debtRatio / 100),
      capacity: String(capacity),
      fiveC: input.fiveC as never,
      recommendation: input.recommendation ?? 'reserve',
      justification: input.justification,
    },
  });
  await getDb().execute(sql`
    UPDATE loan_evaluations SET evaluator_id = app_current_user()
    WHERE application_id = ${input.applicationId}::uuid AND version = ${nextVersion}
  `);
  await prisma.loanApplication.update({
    where: { id: input.applicationId },
    data: { status: 'en_evaluation' },
  });
  await recordApplicationEvent({
    applicationId: input.applicationId,
    kind: 'evaluee',
    fromStatus: app.status,
    toStatus: 'en_evaluation',
    comment: input.justification ?? null,
    payload: {
      version: nextVersion,
      recommendation: input.recommendation ?? 'reserve',
      rnd,
      debtRatio,
      capacity,
    },
  });
  await auditWrite({
    entityType: 'loan_applications',
    entityId: input.applicationId,
    action: 'evaluated',
  });

  return {
    rnd,
    debtRatio,
    capacity,
    recommended,
    recommendation: input.recommendation ?? 'reserve',
    indicative: true,
  };
}

// ---------------------------------------------------------------------------
// US-C-18 — Enregistrer une garantie (rattachée au dossier de demande)
// ---------------------------------------------------------------------------
export interface RegisterGuaranteeInput {
  applicationId: string;
  contractId?: string;
  type: 'caution' | 'nantissement' | 'hypotheque' | 'epargne_garantie';
  description?: string;
  valuation: number;
}

export async function registerGuarantee(input: RegisterGuaranteeInput): Promise<{ id: string }> {
  const prisma = getPrisma();
  if (!Number.isFinite(input.valuation) || input.valuation < 0) {
    throw new HttpError('Valeur de la garantie invalide.', 400, 'bad_request');
  }
  if (!input.contractId) {
    // Stade « demande » : la garantie est copiée dans `guarantees` à l'octroi.
    if (!input.applicationId) {
      throw new HttpError('Garantie : contractId ou applicationId requis.', 400, 'bad_request');
    }
    const app = await prisma.loanApplication.findUnique({
      where: { id: input.applicationId },
      select: { status: true },
    });
    if (!app) throw new HttpError('Demande inconnue.', 404, 'not_found');
    if (['refusee', 'annulee'].includes(app.status)) {
      throw new HttpError(
        `Garantie impossible : la demande est ${app.status === 'annulee' ? 'annulée' : 'refusée'}.`,
        409,
        'invalid_status'
      );
    }
    const [g] = await getDb()
      .insert(loanApplicationGuarantees)
      .values({
        applicationId: input.applicationId,
        type: input.type,
        description: input.description ?? null,
        valuation: String(input.valuation),
        createdBy: sql`app_current_user()`,
      })
      .returning({ id: loanApplicationGuarantees.id });
    await recordApplicationEvent({
      applicationId: input.applicationId,
      kind: 'garantie',
      comment: input.description ?? null,
      payload: { type: input.type, valuation: input.valuation },
    });
    await auditWrite({
      entityType: 'loan_application_guarantees',
      entityId: g.id,
      action: 'created',
    });
    return { id: g.id };
  }
  const row = await prisma.guarantee.create({
    data: {
      contractId: input.contractId,
      type: input.type,
      description: input.description,
      valuation: String(input.valuation),
      status: 'constituee',
    },
    select: { id: true },
  });
  await auditWrite({ entityType: 'guarantees', entityId: row.id, action: 'created' });
  return { id: row.id };
}

// ---------------------------------------------------------------------------
// US-C-21 — Votes du comité
// ---------------------------------------------------------------------------
export async function voteInCommittee(
  applicationId: string,
  voterId: string,
  vote: 'pour' | 'contre' | 'abstention',
  comment?: string
): Promise<{ id: string }> {
  const prisma = getPrisma();
  const app = await prisma.loanApplication.findUnique({
    where: { id: applicationId },
    select: { status: true },
  });
  if (!app) throw new HttpError('Demande inconnue.', 404, 'not_found');
  if (app.status !== 'en_comite' && app.status !== 'en_evaluation') {
    throw new HttpError(`Vote impossible au statut « ${app.status} ».`, 409, 'invalid_status');
  }
  try {
    const row = await prisma.committeeVote.create({
      data: { applicationId, voterId, vote, comment },
      select: { id: true },
    });
    await prisma.loanApplication.update({
      where: { id: applicationId },
      data: { status: 'en_comite' },
    });
    await recordApplicationEvent({
      applicationId,
      kind: 'vote',
      fromStatus: app.status,
      toStatus: 'en_comite',
      comment: comment ?? null,
      payload: { vote },
    });
    await auditWrite({
      entityType: 'loan_applications',
      entityId: applicationId,
      action: 'committee_vote',
    });
    return { id: row.id };
  } catch (err: unknown) {
    if (err instanceof Error && 'code' in err && (err as { code: string }).code === 'P2002') {
      // BUG-2-004 (campagne 2) — plus de 201 {id:""} silencieux : le doublon
      // de vote est un conflit explicite.
      throw new HttpError('Vous avez déjà voté sur cette demande (US-C-21).', 409, 'already_voted');
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// US-C-20 — Décision : double validation + OTP
// ---------------------------------------------------------------------------
export interface DecideInput {
  applicationId: string;
  decidedBy: string;
  approvedBy: string;
  otpCode: string;
  decision: 'approuvee' | 'refusee' | 'complements';
  comment?: string;
}

export async function decideApplication(input: DecideInput): Promise<{ status: string }> {
  const prisma = getPrisma();
  if (input.decidedBy === input.approvedBy) {
    throw new HttpError(
      'La double validation exige deux personnes distinctes (US-C-20).',
      422,
      'double_validation'
    );
  }
  const app = await prisma.loanApplication.findUnique({
    where: { id: input.applicationId },
    select: { status: true, productId: true, clientId: true, amountRequested: true },
  });
  if (!app) throw new HttpError('Demande inconnue.', 404, 'not_found');
  if (!['en_comite', 'en_evaluation', 'soumise'].includes(app.status)) {
    throw new HttpError(`Décision impossible au statut « ${app.status} ».`, 409, 'invalid_status');
  }
  // fin-D1b (phase 4) — garde d'élévation de privilège absente du circuit :
  // rien n'empêchait l'évaluateur du dossier (credits.evaluer) d'être AUSSI
  // le second validateur indépendant (`approvedBy`) de sa propre décision —
  // exactement le risque qu'actors.md §8.2 documente (« personne ne monte ET
  // ne décide seul »). `decidedBy` peut rester l'évaluateur (US-C-20 n'exige
  // qu'UN second validateur distinct, déjà vérifié ci-dessus pour
  // `decidedBy !== approvedBy` — resserrer sur `decidedBy` aussi romprait ce
  // contrat déjà testé) ; c'est `approvedBy`, le second regard indépendant
  // avec son propre OTP, qui doit être réellement indépendant de l'évaluation.
  const lastEvaluation = await getDb().execute<{ evaluator_id: string | null }>(sql`
    SELECT evaluator_id FROM loan_evaluations
    WHERE application_id = ${input.applicationId}::uuid
    ORDER BY version DESC LIMIT 1
  `);
  const evaluatorId = lastEvaluation.rows[0]?.evaluator_id ?? null;
  if (evaluatorId && evaluatorId === input.approvedBy) {
    throw new HttpError(
      "L'évaluateur du dossier ne peut pas en être aussi l'approbateur indépendant (fin-D1b).",
      422,
      'maker_checker'
    );
  }
  // Délégations par montant (P5) : un approbateur ne valide pas au-delà de son plafond.
  if (input.decision === 'approuvee') {
    const amount = Number(app.amountRequested);
    await assertWithinDelegation(input.decidedBy, 'credits.decider', amount);
    await assertWithinDelegation(input.approvedBy, 'credits.approuver', amount);
  }
  // US-C-18 : garantie obligatoire
  const garantieObligatoire =
    (
      (await getProductParam(app.productId, 'garantie_obligatoire')) as {
        obligatoire?: boolean;
      } | null
    )?.obligatoire === true;
  if (garantieObligatoire && input.decision === 'approuvee') {
    const db = getDb();
    const declared = await db.execute<{ id: string }>(sql`
      SELECT 1 FROM loan_application_guarantees ag
      WHERE ag.application_id = ${input.applicationId}::uuid
      UNION ALL
      SELECT 1 FROM guarantees g
      JOIN contracts c ON c.id = g.contract_id
      WHERE c.client_id = ${app.clientId}
      LIMIT 1
    `);
    if (declared.rows.length === 0) {
      throw new HttpError(
        'Produit avec garantie obligatoire : enregistrez une garantie avant la décision (US-C-18).',
        422,
        'guarantee_required'
      );
    }
  }
  // OTP de la 2ᵉ personne
  await verifyOtp(input.approvedBy, 'decision_credit', input.otpCode);
  await prisma.applicationDecision.create({
    data: {
      applicationId: input.applicationId,
      decidedBy: input.decidedBy,
      approvedBy: input.approvedBy,
      otpVerifiedAt: new Date(),
      decision: input.decision,
    },
  });
  await prisma.loanApplication.update({
    where: { id: input.applicationId },
    data: { status: input.decision },
  });
  await recordApplicationEvent({
    applicationId: input.applicationId,
    kind: 'decision',
    fromStatus: app.status,
    toStatus: input.decision,
    comment: input.comment ?? null,
    payload: { decision: input.decision, decidedBy: input.decidedBy, approvedBy: input.approvedBy },
  });
  await auditWrite({
    entityType: 'loan_applications',
    entityId: input.applicationId,
    action: `decided.${input.decision}`,
  });
  // Phase 7 : avant cette phase, aucun événement crédit ne notifiait jamais
  // le client — ni dev-stub ni envoi réel. Canal choisi par SA préférence
  // (clients.notification_channel), jamais imposé.
  const decisionLabel =
    input.decision === 'approuvee'
      ? 'approuvée'
      : input.decision === 'refusee'
        ? 'refusée'
        : 'en attente de compléments';
  await notifyClient(
    app.clientId,
    `Votre demande de crédit est ${decisionLabel}.`,
    'Décision sur votre demande de crédit'
  );
  return { status: input.decision };
}

// ---------------------------------------------------------------------------
// US-C-25 — Octroi : contrat + échéancier + installments
// ---------------------------------------------------------------------------
export interface DisburseInput {
  contractId: string;
  channel: 'guichet' | 'mobile_money';
  registerId?: string;
  otpCode: string;
  requestedBy: string;
}

export async function createContractAndSchedule(input: {
  applicationId: string;
  /** Par défaut : la structure du client demandeur. */
  structureId?: string;
  contractNo: string;
  generatedBy: string;
}): Promise<{ contractId: string; scheduleId: string }> {
  const prisma = getPrisma();
  const app = await prisma.loanApplication.findUnique({
    where: { id: input.applicationId },
  });
  if (!app) throw new HttpError('Demande inconnue.', 404, 'not_found');
  if (app.status !== 'approuvee') {
    throw new HttpError(
      `Octroi impossible : la demande n'est pas approuvée (${app.status}).`,
      409,
      'invalid_status'
    );
  }
  const already = await getDb().execute(
    sql`SELECT 1 FROM contracts WHERE application_id = ${input.applicationId}::uuid`
  );
  if (already.rows.length > 0) {
    throw new HttpError(
      'Cette demande a déjà été octroyée (contrat existant).',
      409,
      'already_granted'
    );
  }
  const clientStructure = await getDb().execute<{ structure_id: string | null }>(
    sql`SELECT structure_id FROM clients WHERE id = ${app.clientId}::uuid`
  );
  const structureId = input.structureId ?? clientStructure.rows[0]?.structure_id ?? null;
  if (!structureId) {
    throw new HttpError(
      "Octroi impossible : le client n'est rattaché à aucune agence.",
      422,
      'no_structure'
    );
  }
  const params = {
    taux: (await getProductParam(app.productId, 'taux')) ?? { valeur: 0 },
    echeances: (await getProductParam(app.productId, 'echeances')) ?? {
      frequence: 'mensuel',
      amortissement: 'constant',
    },
  };

  const decision = await prisma.applicationDecision.findFirst({
    where: { applicationId: input.applicationId },
    orderBy: { decidedAt: 'desc' },
    select: { decidedBy: true },
  });

  const contract = await prisma.contract.create({
    data: {
      clientId: app.clientId,
      productId: app.productId,
      structureId,
      contractNo: input.contractNo,
      type: 'credit',
      amount: app.amountRequested,
      interestRate: String(Number((params.taux as { valeur?: number }).valeur ?? 0) / 100),
      paramsSnapshot: params as never,
      issuedAt: new Date(),
      approvedBy: decision?.decidedBy ?? null,
      createdBy: input.generatedBy,
    },
    select: { id: true },
  });
  const grantDb = getDb();
  await grantDb.execute(
    sql`UPDATE contracts SET application_id = ${input.applicationId}::uuid,
          group_id = (SELECT group_id FROM loan_applications WHERE id = ${input.applicationId}::uuid)
        WHERE id = ${contract.id}::uuid`
  );
  // Garanties déclarées au stade de la demande → garanties du contrat.
  const appGuarantees = await grantDb
    .select()
    .from(loanApplicationGuarantees)
    .where(eq(loanApplicationGuarantees.applicationId, input.applicationId));
  for (const ag of appGuarantees) {
    const created = await prisma.guarantee.create({
      data: {
        contractId: contract.id,
        type: ag.type,
        description: ag.description,
        valuation: ag.valuation,
        status: 'constituee',
      },
      select: { id: true },
    });
    await grantDb
      .update(loanApplicationGuarantees)
      .set({ guaranteeId: created.id })
      .where(eq(loanApplicationGuarantees.id, ag.id));
  }

  const schedule = await prisma.loanSchedule.create({
    data: { contractId: contract.id, generatedBy: input.generatedBy },
    select: { id: true },
  });

  // Échéancier initial (amortissement constant)
  const amount = Number(app.amountRequested);
  const annualRate = Number((params.taux as { valeur?: number }).valeur ?? 0);
  const monthlyRate = annualRate / 100 / 12;
  const duration = app.duration;
  const principalShare = roundMoney(amount / duration);
  let remaining = amount;
  const due = new Date();
  for (let n = 1; n <= duration; n++) {
    due.setMonth(due.getMonth() + 1);
    const interest = roundMoney(remaining * monthlyRate);
    const principal = n === duration ? roundMoney(remaining) : principalShare;
    remaining = roundMoney(remaining - principal);
    await prisma.installment.create({
      data: {
        scheduleId: schedule.id,
        dueDate: new Date(due),
        principal: String(principal),
        interest: String(interest),
        fees: '0',
        total: String(roundMoney(principal + interest)),
      },
    });
  }
  await grantDb.execute(
    sql`UPDATE contracts SET maturity_date = ${new Date(due)} WHERE id = ${contract.id}::uuid`
  );
  await recordApplicationEvent({
    applicationId: input.applicationId,
    kind: 'octroyee',
    fromStatus: 'approuvee',
    toStatus: 'approuvee',
    payload: {
      contractId: contract.id,
      contractNo: input.contractNo,
      guarantees: appGuarantees.length,
    },
  });
  await auditWrite({
    entityType: 'contracts',
    entityId: contract.id,
    action: 'granted',
  });
  return { contractId: contract.id, scheduleId: schedule.id };
}

// ---------------------------------------------------------------------------
// US-C-26 → 28 — Décaissement (guichet / mobile money) + primes & épargne
// ---------------------------------------------------------------------------
export async function disburseCredit(
  input: DisburseInput
): Promise<{ id: string; status: string }> {
  const prisma = getPrisma();
  if (input.channel === 'guichet' && !input.registerId) {
    throw new HttpError('Décaissement guichet : caisse requise.', 400, 'bad_request');
  }
  const contract = await prisma.contract.findUnique({
    where: { id: input.contractId },
  });
  if (!contract) throw new HttpError('Contrat inconnu.', 404, 'not_found');
  if (contract.status !== 'actif') {
    throw new HttpError(
      `Décaissement refusé : contrat au statut « ${contract.status} » (US-C-26).`,
      409,
      'invalid_status'
    );
  }
  if (!contract.approvedBy) {
    throw new HttpError(
      'Décaissement refusé : approbation non tracée (US-C-26).',
      422,
      'not_approved'
    );
  }
  // LCB-FT (phase 6) : un client gelé APRÈS l'octroi d'un contrat ne doit pas
  // pouvoir en recevoir le décaissement — seule l'épargne était gardée avant
  // cette phase (voir common/aml-guard.ts).
  await requireNotFrozen(contract.clientId);

  await verifyOtp(input.requestedBy, 'decaissement', input.otpCode);

  const amount = Number(contract.amount);
  const fees = await prisma.productFee.findMany({
    where: { productId: contract.productId },
  });
  let feesTotal = 0;
  let insurancePremium = 0;
  for (const f of fees) {
    const value = Number(f.value);
    const amt = f.mode === 'pourcentage' ? (amount * value) / 100 : value;
    if (f.feeType === 'assurance') insurancePremium += amt;
    else feesTotal += amt;
  }
  const netAmount = roundMoney(amount - feesTotal - insurancePremium);
  if (netAmount < 0) {
    throw new HttpError(
      'Frais supérieurs au montant : décaissement impossible.',
      422,
      'fees_exceed'
    );
  }

  const existing = await prisma.disbursement.findFirst({
    where: { contractId: contract.id, status: 'planifie' },
  });
  if (existing) {
    throw new HttpError('Décaissement déjà planifié pour ce contrat.', 409, 'already_planned');
  }

  // BUG-2-002 (campagne 2) — le guichet ne peut pas payer plus que le cash
  // réellement en caisse : solde = somme signée des opérations validées
  // (même grille que la clôture : encaissement/retrait_banque +,
  // decaissement/depot_banque −). Les opérations en attente de double
  // validation ne comptent pas (pas encore payées).
  if (input.channel === 'guichet' && input.registerId) {
    const bal = await getDb().execute<{ total: string }>(sql`
      SELECT COALESCE(SUM(
        CASE WHEN type = 'encaissement' THEN amount
             WHEN type = 'decaissement' THEN -amount
             WHEN type = 'retrait_banque' THEN amount
             WHEN type = 'depot_banque' THEN -amount
             ELSE 0 END), 0)::text AS total
      FROM cash_operations
      WHERE register_id = ${input.registerId}::uuid
        AND status = 'validee'
    `);
    const available = roundMoney(Number(bal.rows[0]?.total ?? '0'));
    if (netAmount > available) {
      throw new HttpError(
        `Fond de caisse insuffisant : disponible ${available} XOF, décaissement demandé ${netAmount} XOF. Approvisionnez la caisse (US-C-26).`,
        409,
        'insufficient_funds'
      );
    }
  }

  const disb = await prisma.disbursement.create({
    data: {
      contractId: contract.id,
      channel: input.channel,
      registerId: input.registerId,
      grossAmount: String(amount),
      feesTotal: String(roundMoney(feesTotal)),
      insurancePremium: String(roundMoney(insurancePremium)),
      netAmount: String(netAmount),
      status: input.channel === 'mobile_money' ? 'en_attente' : 'execute',
      otpVerifiedAt: new Date(),
      createdBy: input.requestedBy,
    },
    select: { id: true, status: true },
  });

  // Guichet → opération de caisse tracée (US-C-26)
  if (input.channel === 'guichet' && input.registerId) {
    await prisma.cashOperation.create({
      data: {
        registerId: input.registerId,
        type: 'decaissement',
        category: 'credit',
        amount: String(netAmount),
        clientId: contract.clientId,
        contractId: contract.id,
        counterpartUser: input.requestedBy,
        otpVerifiedAt: new Date(),
        status: 'validee',
        createdBy: input.requestedBy,
      },
    });
  }
  // SP10-T1 — écriture automatique décaissement
  if (input.registerId) {
    const registerType = await prisma.cashRegister.findUnique({
      where: { id: input.registerId },
      select: { type: true },
    });
    await postDisbursementEntry({
      disbursementId: disb.id,
      grossAmount: amount,
      feesTotal: roundMoney(feesTotal),
      insurancePremium: roundMoney(insurancePremium),
      savingsBlocked: 0,
      netAmount,
      channel: input.channel,
      registerType: registerType?.type ?? null,
      structureId: contract.structureId,
      createdBy: input.requestedBy,
      entryDate: new Date(),
    });
  }
  const origin = await getDb().execute<{ application_id: string | null }>(
    sql`SELECT application_id FROM contracts WHERE id = ${contract.id}::uuid`
  );
  const originId = origin.rows[0]?.application_id;
  if (originId) {
    await recordApplicationEvent({
      applicationId: originId,
      kind: 'decaissee',
      payload: {
        contractId: contract.id,
        disbursementId: disb.id,
        channel: input.channel,
        netAmount,
        status: disb.status,
      },
    });
  }
  await auditWrite({
    entityType: 'disbursements',
    entityId: disb.id,
    action: `disbursed.${input.channel}`,
  });
  // Phase 7 : notification de décaissement, absente avant cette phase.
  await notifyClient(
    contract.clientId,
    `Votre crédit de ${netAmount} XOF a été décaissé.`,
    'Décaissement de votre crédit'
  );
  return { id: disb.id, status: disb.status };
}

// ---------------------------------------------------------------------------
// SC-BO-10/13 — Contrats du back-office (crédits.lire)
// ---------------------------------------------------------------------------
export interface ContractRow {
  id: string;
  contractNo: string;
  clientName: string | null;
  amount: number;
  interestRate: number | null;
  status: string;
  issuedAt: Date | null;
  nextDueDate: string | null;
  nextAmount: number | null;
  remaining: number;
}

export interface ContractsSummary {
  active: number;
  outstanding: number;
  avgRate: number | null;
  late: number;
}

/** Liste des contrats du tenant + agrégats portefeuille (SC-BO-10/13). */
/** Une échéance d'un contrat, vue calendrier (crédit). */
export interface CreditCalendarItem {
  installmentId: string;
  contractId: string;
  contractNo: string;
  clientName: string | null;
  dueDate: string;
  total: string;
  paidAmount: string;
  remaining: string;
  status: string;
  overdue: boolean;
}

/** Échéances de tous les contrats dont la date d'échéance tombe dans la période (inclusive). */
export async function listCreditCalendar(range: {
  from: string;
  to: string;
}): Promise<CreditCalendarItem[]> {
  const rows = await getDb().execute<Record<string, unknown>>(sql`
    SELECT i.id AS "installmentId",
           c.id AS "contractId",
           c.contract_no AS "contractNo",
           (cl.first_name || ' ' || cl.last_name) AS "clientName",
           to_char(i.due_date, 'YYYY-MM-DD') AS "dueDate",
           i.total::text AS total,
           i.paid_amount::text AS "paidAmount",
           greatest(i.total - i.paid_amount, 0)::text AS remaining,
           i.status::text AS status,
           (i.due_date < CURRENT_DATE AND i.status NOT IN ('payee', 'suspendue')) AS overdue
    FROM installments i
    JOIN loan_schedules s ON s.id = i.schedule_id
    JOIN contracts c ON c.id = s.contract_id
    JOIN clients cl ON cl.id = c.client_id
    WHERE i.due_date BETWEEN ${range.from}::date AND ${range.to}::date
    ORDER BY i.due_date ASC, c.contract_no ASC
  `);
  return rows.rows.map(r => ({
    installmentId: String(r.installmentId),
    contractId: String(r.contractId),
    contractNo: String(r.contractNo),
    clientName: r.clientName == null ? null : String(r.clientName),
    dueDate: String(r.dueDate),
    total: String(r.total),
    paidAmount: String(r.paidAmount),
    remaining: String(r.remaining),
    status: String(r.status),
    overdue: r.overdue === true,
  }));
}

// Phase 9 (fin-F3) : avant cette phase, cette liste n'était bornée par
// AUCUNE limite — un SELECT complet quel que soit le nombre de contrats.
// Plafond par défaut généreux (200) plutôt qu'une vraie pagination (page/
// curseur) côté écran, qui reste à construire — ce plafond protège déjà la
// requête d'un portefeuille qui grossit sans jamais planter l'écran.
const DEFAULT_LIST_LIMIT = 200;
const MAX_LIST_LIMIT = 500;

export async function listContracts(opts: { limit?: number; offset?: number } = {}): Promise<{
  contracts: ContractRow[];
  summary: ContractsSummary;
}> {
  const db = getDb();
  const limit = Math.min(
    opts.limit && opts.limit > 0 ? opts.limit : DEFAULT_LIST_LIMIT,
    MAX_LIST_LIMIT
  );
  const offset = opts.offset && opts.offset > 0 ? opts.offset : 0;
  const rows = await db.execute<Record<string, unknown>>(sql`
    SELECT c.id,
           c.contract_no AS "contractNo",
           (cl.first_name || ' ' || cl.last_name) AS "clientName",
           c.amount,
           c.interest_rate AS "interestRate",
           c.status,
           c.issued_at AS "issuedAt",
           nxt.due_date AS "nextDueDate",
           nxt.total AS "nextAmount",
           nxt.remaining
    FROM contracts c
    JOIN clients cl ON cl.id = c.client_id
    LEFT JOIN LATERAL (
      SELECT ins.due_date, ins.total, COUNT(*) OVER ()::int AS remaining
      FROM installments ins
      JOIN loan_schedules s ON s.id = ins.schedule_id
      WHERE s.contract_id = c.id AND ins.status <> 'payee'
      ORDER BY ins.due_date ASC
      LIMIT 1
    ) nxt ON true
    ORDER BY c.created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `);
  const contracts: ContractRow[] = rows.rows.map(r => ({
    id: String(r.id),
    contractNo: String(r.contractNo),
    clientName: r.clientName == null ? null : String(r.clientName),
    amount: r.amount == null ? 0 : Number(r.amount),
    interestRate: r.interestRate == null ? null : Number(r.interestRate),
    status: String(r.status),
    issuedAt: r.issuedAt == null ? null : new Date(String(r.issuedAt)),
    nextDueDate: r.nextDueDate == null ? null : String(r.nextDueDate),
    nextAmount: r.nextAmount == null ? null : Number(r.nextAmount),
    remaining: r.remaining == null ? 0 : Number(r.remaining),
  }));
  const kpis = await db.execute<Record<string, unknown>>(sql`
    SELECT COUNT(*) FILTER (WHERE status = 'actif')::int AS active,
           COALESCE(SUM(amount) FILTER (WHERE status = 'actif'), 0) AS outstanding,
           AVG(interest_rate) FILTER (WHERE status = 'actif') AS "avgRate",
           (SELECT COUNT(*)::int
              FROM installments ins
              JOIN loan_schedules s ON s.id = ins.schedule_id
              WHERE ins.status <> 'payee'
                AND ins.due_date < CURRENT_DATE) AS late
    FROM contracts
  `);
  const k = kpis.rows[0] ?? {};
  return {
    contracts,
    summary: {
      active: Number(k.active ?? 0),
      outstanding: Number(k.outstanding ?? 0),
      avgRate: k.avgRate == null ? null : Number(k.avgRate),
      late: Number(k.late ?? 0),
    },
  };
}
