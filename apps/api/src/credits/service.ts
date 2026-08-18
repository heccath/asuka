// Service Crédits — Sprint 5–6 (US-C-12 → 28).
// Conventions socle : toutes les requêtes passent par getDb() (transaction +
// RLS tenant/structure de la requête), l'audit par auditWrite, l'OTP par le
// module auth (verifyOtp). La décision finale reste HUMAINE (US-C-19) : les
// calculs (RND, capacité, endettement) sont indicatifs, jamais bloquants.
import { and, eq, sql } from 'drizzle-orm';

import { postDisbursementEntry } from '../accounting/service.js';
import { verifyOtp } from '../auth/service.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import {
  applicationDecisions,
  cashOperations,
  cashRegisters,
  clients,
  committeeVotes,
  contracts,
  disbursements,
  guarantees,
  installments,
  loanApplications,
  loanEvaluations,
  loanSchedules,
  productFees,
  productParameters,
  products,
} from '../db/schema.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
type Db = ReturnType<typeof getDb>;

/** Lit un paramètre produit (montant_min, taux, echeances, epargne-prealable…). */
async function getProductParam(
  db: Db,
  productId: string,
  key: string
): Promise<Record<string, unknown> | null> {
  const rows = await db
    .select({ value: productParameters.value })
    .from(productParameters)
    .where(and(eq(productParameters.productId, productId), eq(productParameters.key, key)))
    .limit(1);
  return (rows[0]?.value as Record<string, unknown> | undefined) ?? null;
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
  annualRate: number; // % par an
  monthlyRate: number; // taux mensuel (décimal)
  fees: { type: string; label: string; amount: number }[];
  totalFees: number;
  totalInterest: number;
  totalRepayable: number;
  monthlyPayment: number; // mensualité constante (échéancier constant)
  schedule: { n: number; dueDate: Date; principal: number; interest: number; total: number }[];
  teg: number; // TEG indicatif (frais + intérêts sur capital décaissé)
  indicative: boolean; // toujours true : décision humaine (US-C-15/19)
}

/**
 * Calcule l'échéancier prévisionnel à partir des paramètres produit
 * (products.md §2.3). Amortissement : constant (défaut) ou in-fine — la
 * « mensualité constante » (annuités) est fournie comme repère.
 */
export async function simulateCredit(input: SimulateInput): Promise<SimulateResult> {
  const db = getDb();
  const product = await db
    .select()
    .from(products)
    .where(eq(products.id, input.productId))
    .limit(1)
    .then(r => r[0]);
  if (!product) throw new Error('Produit inconnu.');

  const min = Number((await getProductParam(db, product.id, 'montant_min')) ?? 0);
  const max = Number((await getProductParam(db, product.id, 'montant_max')) ?? Infinity);
  const dureeMin = Number((await getProductParam(db, product.id, 'duree_min')) ?? 1);
  const dureeMax = Number((await getProductParam(db, product.id, 'duree_max')) ?? 60);
  if (input.amount < min || input.amount > max) {
    throw new Error(`Montant hors bornes du produit (${min} – ${max}).`);
  }
  if (input.duration < dureeMin || input.duration > dureeMax) {
    throw new Error(`Durée hors bornes du produit (${dureeMin} – ${dureeMax}).`);
  }

  const taux = (await getProductParam(db, product.id, 'taux')) ?? { valeur: 0 };
  const annualRate = Number((taux as { valeur?: number }).valeur ?? 0);
  const monthlyRate = annualRate / 100 / 12;
  const amortissement =
    ((await getProductParam(db, product.id, 'echeances')) as { amortissement?: string } | null)
      ?.amortissement ?? 'constant';

  // Frais (product_fees : dossier %, assurance %)
  const fees = await db
    .select()
    .from(productFees)
    .where(and(eq(productFees.productId, product.id), eq(productFees.imputation, 'client')));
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
  // TEG indicatif : intérêts + frais rapportés au capital, sur la durée
  const teg = roundMoney(((totalInterest + totalFees) / capital) * (12 / input.duration) * 100);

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
}

/** Règle partagée (US-C-06/13) : toute action sensible exige KYC validé + pièce à jour. */
export async function assertClientEligible(clientId: string): Promise<void> {
  const db = getDb();
  const rows = await db.execute<Record<string, unknown>>(sql`
    SELECT c.kyc_status,
           EXISTS (SELECT 1 FROM client_documents d
                   WHERE d.client_id = c.id AND d.document_type = 'piece_identite'
                     AND d.status = 'valide' AND d.valid_until > now()) AS id_valid
    FROM clients c WHERE c.id = ${clientId}
  `);
  const row = rows.rows[0];
  if (!row || row.kyc_status !== 'valide' || !row.id_valid) {
    throw new Error(
      row && row.kyc_status !== 'valide'
        ? 'KYC non validé : la demande est bloquée tant que le dossier n’est pas approuvé.'
        : 'Pièce d’identité manquante ou expirée : renouvelez votre pièce avant de soumettre (US-C-06/13).'
    );
  }
}

export async function submitApplication(
  input: SubmitApplicationInput
): Promise<{ id: string; status: string }> {
  const db = getDb();
  await assertClientEligible(input.clientId);
  // Pré-qualification indicative (capacité brute, US-C-15) — non bloquante.
  const client = await db
    .select({ id: clients.id })
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1)
    .then(r => r[0]);
  if (!client) throw new Error('Client inconnu.');

  const rows = await db
    .insert(loanApplications)
    .values({
      clientId: input.clientId,
      productId: input.productId,
      amountRequested: String(input.amount),
      duration: input.duration,
      status: 'soumise',
      consentVersion: input.consentVersion,
      consentAt: new Date(),
      submittedAt: new Date(),
      preQualification: { indicative: true },
    })
    .returning({ id: loanApplications.id, status: loanApplications.status });
  const app = rows[0];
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
  debtRatio: number; // %
  capacity: number;
  recommended: boolean;
  recommendation: string;
  indicative: boolean;
}

export async function evaluateApplication(input: EvaluateInput): Promise<EvaluateResult> {
  const db = getDb();
  const app = await db
    .select()
    .from(loanApplications)
    .where(eq(loanApplications.id, input.applicationId))
    .limit(1)
    .then(r => r[0]);
  if (!app) throw new Error('Demande inconnue.');
  if (app.status !== 'en_evaluation' && app.status !== 'soumise') {
    throw new Error(`Évaluation impossible au statut « ${app.status} ».`);
  }

  const rnd = roundMoney(input.monthlyIncome - input.monthlyExpenses);
  const debtRatio = roundMoney((input.monthlyExpenses / Math.max(input.monthlyIncome, 1)) * 100);
  // Capacité : 50 % du RND (cible 40–50 %, US-C-19)
  const capacity = roundMoney(rnd * 0.5);
  const recommended =
    (input.recommendation ?? 'reserve') === 'favorable' ||
    (input.recommendation === undefined && debtRatio <= 50 && capacity > 0);

  // Versionnement : chaque évaluation produit une ligne (l'historique reste tracé)
  const current = await db
    .select({ version: loanEvaluations.version })
    .from(loanEvaluations)
    .where(eq(loanEvaluations.applicationId, input.applicationId))
    .orderBy(sql`version desc`)
    .limit(1)
    .then(r => r[0]);
  await db.insert(loanEvaluations).values({
    applicationId: input.applicationId,
    version: (current?.version ?? 0) + 1,
    monthlyIncome: String(input.monthlyIncome),
    monthlyExpenses: String(input.monthlyExpenses),
    rnd: String(rnd),
    debtRatio: String(debtRatio / 100),
    capacity: String(capacity),
    fiveC: input.fiveC,
    recommendation: input.recommendation ?? 'reserve',
    justification: input.justification,
  });
  await db
    .update(loanApplications)
    .set({ status: 'en_evaluation', updatedAt: new Date() })
    .where(eq(loanApplications.id, input.applicationId));
  await auditWrite({
    entityType: 'loan_applications',
    entityId: input.applicationId,
    action: 'evaluated',
  });

  return { rnd, debtRatio, capacity, recommended, recommendation: input.recommendation ?? 'reserve', indicative: true };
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

/**
 * Enregistre une garantie sur le contrat (US-C-18). Si le produit exige une
 * garantie obligatoire, `decideApplication` refusera la décision sans garantie
 * enregistrée (règle US-C-18 « le dossier ne peut pas passer à la décision »).
 */
export async function registerGuarantee(
  input: RegisterGuaranteeInput
): Promise<{ id: string }> {
  const db = getDb();
  if (!input.contractId) {
    throw new Error("Garantie : contrat requis (octroyez d'abord la demande).");
  }
  const rows = await db
    .insert(guarantees)
    .values({
      contractId: input.contractId,
      type: input.type,
      description: input.description,
      valuation: String(input.valuation),
      status: 'constituee',
    })
    .returning({ id: guarantees.id });
  await auditWrite({ entityType: 'guarantees', entityId: rows[0].id, action: 'created' });
  return { id: rows[0].id };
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
  const db = getDb();
  const app = await db
    .select({ status: loanApplications.status })
    .from(loanApplications)
    .where(eq(loanApplications.id, applicationId))
    .limit(1)
    .then(r => r[0]);
  if (!app) throw new Error('Demande inconnue.');
  if (app.status !== 'en_comite' && app.status !== 'en_evaluation') {
    throw new Error(`Vote impossible au statut « ${app.status} ».`);
  }
  const rows = await db
    .insert(committeeVotes)
    .values({ applicationId, voterId, vote, comment })
    .onConflictDoNothing({ target: [committeeVotes.applicationId, committeeVotes.voterId] })
    .returning({ id: committeeVotes.id });
  await db
    .update(loanApplications)
    .set({ status: 'en_comite', updatedAt: new Date() })
    .where(eq(loanApplications.id, applicationId));
  await auditWrite({
    entityType: 'loan_applications',
    entityId: applicationId,
    action: 'committee_vote',
  });
  return { id: rows[0]?.id ?? '' };
}

// ---------------------------------------------------------------------------
// US-C-20 — Décision : double validation + OTP
// ---------------------------------------------------------------------------
export interface DecideInput {
  applicationId: string;
  decidedBy: string; // 1ᵉʳ approbateur
  approvedBy: string; // 2ᵉ personne (obligatoire — US-C-20)
  otpCode: string; // OTP de la 2ᵉ personne
  decision: 'approuvee' | 'refusee' | 'complements';
  comment?: string;
}

export async function decideApplication(input: DecideInput): Promise<{ status: string }> {
  const db = getDb();
  if (input.decidedBy === input.approvedBy) {
    throw new Error('La double validation exige deux personnes distinctes (US-C-20).');
  }
  const app = await db
    .select({ status: loanApplications.status, productId: loanApplications.productId, clientId: loanApplications.clientId })
    .from(loanApplications)
    .where(eq(loanApplications.id, input.applicationId))
    .limit(1)
    .then(r => r[0]);
  if (!app) throw new Error('Demande inconnue.');
  if (!['en_comite', 'en_evaluation', 'soumise'].includes(app.status)) {
    throw new Error(`Décision impossible au statut « ${app.status} ».`);
  }
  // US-C-18 : si le produit exige une garantie obligatoire et qu'aucune n'est
  // enregistrée, la décision d'approbation est refusée — le dossier doit passer
  // par l'enregistrement d'une garantie (`registerGuarantee`) avant décision.
  const garantieObligatoire =
    ((await getProductParam(db, app.productId, 'garantie_obligatoire')) as
      | { obligatoire?: boolean }
      | null)?.obligatoire === true;
  if (garantieObligatoire && input.decision === 'approuvee') {
    const declared = await db
      .select({ id: guarantees.id })
      .from(guarantees)
      .where(
        sql`contract_id IN (SELECT id FROM contracts WHERE client_id = ${app.clientId})`
      )
      .limit(1);
    if (declared.length === 0) {
      throw new Error(
        'Produit avec garantie obligatoire : enregistrez une garantie avant la décision (US-C-18).'
      );
    }
  }
  // OTP de la 2ᵉ personne — échec = décision refusée + tracé (US-C-20)
  await verifyOtp(input.approvedBy, 'decision_credit', input.otpCode);
  await db.insert(applicationDecisions).values({
    applicationId: input.applicationId,
    decidedBy: input.decidedBy,
    approvedBy: input.approvedBy,
    otpVerifiedAt: new Date(),
    decision: input.decision,
  });
  await db
    .update(loanApplications)
    .set({ status: input.decision, updatedAt: new Date() })
    .where(eq(loanApplications.id, input.applicationId));
  await auditWrite({
    entityType: 'loan_applications',
    entityId: input.applicationId,
    action: `decided.${input.decision}`,
  });
  return { status: input.decision };
}

// ---------------------------------------------------------------------------
// US-C-25 — Octroi : contrat + échéancier + installments
// ---------------------------------------------------------------------------
export interface DisburseInput {
  contractId: string;
  channel: 'guichet' | 'mobile_money';
  registerId?: string; // requis si guichet
  otpCode: string;
  requestedBy: string;
}

export async function createContractAndSchedule(input: {
  applicationId: string;
  structureId: string;
  contractNo: string;
  generatedBy: string;
}): Promise<{ contractId: string; scheduleId: string }> {
  const db = getDb();
  const app = await db
    .select()
    .from(loanApplications)
    .where(eq(loanApplications.id, input.applicationId))
    .limit(1)
    .then(r => r[0]);
  if (!app) throw new Error('Demande inconnue.');
  if (app.status !== 'approuvee') {
    throw new Error(`Octroi impossible : la demande n'est pas approuvée (${app.status}).`);
  }

  const tenantId = await db
    .execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
    .then(r => r.rows[0]?.id);
  const params = {
    taux: (await getProductParam(db, app.productId, 'taux')) ?? { valeur: 0 },
    echeances:
      (await getProductParam(db, app.productId, 'echeances')) ?? { frequence: 'mensuel', amortissement: 'constant' },
  };

  // Approbation tracée : dernier décideur enregistré (application_decisions).
  const decision = await db
    .select({ decidedBy: applicationDecisions.decidedBy })
    .from(applicationDecisions)
    .where(eq(applicationDecisions.applicationId, input.applicationId))
    .orderBy(sql`decided_at desc`)
    .limit(1)
    .then(r => r[0]);

  const contract = await db
    .insert(contracts)
    .values({
      tenantId: tenantId ?? '',
      clientId: app.clientId,
      productId: app.productId,
      structureId: input.structureId,
      contractNo: input.contractNo,
      type: 'credit',
      amount: app.amountRequested,
      interestRate: String(Number((params.taux as { valeur?: number }).valeur ?? 0) / 100),
      paramsSnapshot: params,
      issuedAt: new Date(),
      approvedBy: decision?.decidedBy ?? null,
      createdBy: input.generatedBy,
    })
    .returning({ id: contracts.id });

  const schedule = await db
    .insert(loanSchedules)
    .values({ contractId: contract[0].id, generatedBy: input.generatedBy })
    .returning({ id: loanSchedules.id });

  // Échéancier initial (amortissement constant — même logique que la simulation)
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
    await db.insert(installments).values({
      tenantId: tenantId ?? '',
      scheduleId: schedule[0].id,
      dueDate: new Date(due),
      principal: String(principal),
      interest: String(interest),
      fees: '0',
      total: String(roundMoney(principal + interest)),
    });
  }
  // La demande reste « approuvee » (aucun statut « octroyee » dans l'enum) —
  // le passage à « complements » serait sémantiquement faux (US-C-22 notifierait
  // au client une demande de pièces).
  await db
    .update(loanApplications)
    .set({ status: 'approuvee', updatedAt: new Date() })
    .where(eq(loanApplications.id, input.applicationId));
  await auditWrite({
    entityType: 'contracts',
    entityId: contract[0].id,
    action: 'granted',
  });
  return { contractId: contract[0].id, scheduleId: schedule[0].id };
}

// ---------------------------------------------------------------------------
// US-C-26 → 28 — Décaissement (guichet / mobile money) + primes & épargne
// ---------------------------------------------------------------------------
export async function disburseCredit(input: DisburseInput): Promise<{ id: string; status: string }> {
  const db = getDb();
  if (input.channel === 'guichet' && !input.registerId) {
    throw new Error('Décaissement guichet : caisse requise.');
  }
  const contract = await db
    .select()
    .from(contracts)
    .where(eq(contracts.id, input.contractId))
    .limit(1)
    .then(r => r[0]);
  if (!contract) throw new Error('Contrat inconnu.');
  if (contract.status !== 'actif') {
    throw new Error(`Décaissement refusé : contrat au statut « ${contract.status} » (US-C-26).`);
  }
  // US-C-26 : crédit approuvé (approbation tracée à l'octroi — approvedBy) et
  // consenti (consentement versionné exigé au dépôt de demande, US-C-13).
  if (!contract.approvedBy) {
    throw new Error('Décaissement refusé : approbation non tracée (US-C-26).');
  }

  await verifyOtp(input.requestedBy, 'decaissement', input.otpCode);

  const amount = Number(contract.amount);
  // Primes & frais déduits du montant (US-C-28) — depuis les frais produit
  const fees = await db
    .select()
    .from(productFees)
    .where(eq(productFees.productId, contract.productId));
  let feesTotal = 0;
  let insurancePremium = 0;
  for (const f of fees) {
    const value = Number(f.value);
    const amt = f.mode === 'pourcentage' ? (amount * value) / 100 : value;
    if (f.feeType === 'assurance') insurancePremium += amt;
    else feesTotal += amt;
  }
  const netAmount = roundMoney(amount - feesTotal - insurancePremium);
  if (netAmount < 0) throw new Error('Frais supérieurs au montant : décaissement impossible.');

  const tenantId = await db
    .execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
    .then(r => r.rows[0]?.id);

  const existing = await db
    .select({ id: disbursements.id })
    .from(disbursements)
    .where(and(eq(disbursements.contractId, contract.id), eq(disbursements.status, 'planifie')))
    .limit(1);
  if (existing.length > 0) {
    throw new Error('Décaissement déjà planifié pour ce contrat.');
  }
  const disb = await db
    .insert(disbursements)
    .values({
      tenantId: tenantId ?? '',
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
    })
    .returning({ id: disbursements.id, status: disbursements.status });

  // Guichet → opération de caisse tracée (US-C-26)
  if (input.channel === 'guichet' && disb[0] && input.registerId) {
    await db.insert(cashOperations).values({
      tenantId: tenantId ?? '',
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
    });
  }
  // SP10-T1 — écriture automatique décaissement (accounting.md §3) :
  //   D 411 (gross) | C Caisse (net) + C 763 frais + C 416 épargne bloquée
  //   + C 471 assurance (transit).
  if (disb[0]) {
    const registerType = input.registerId
      ? await db
          .select({ type: cashRegisters.type })
          .from(cashRegisters)
          .where(eq(cashRegisters.id, input.registerId))
          .limit(1)
          .then(r => r[0]?.type)
      : undefined;
    await postDisbursementEntry({
      disbursementId: disb[0].id,
      grossAmount: amount,
      feesTotal: roundMoney(feesTotal),
      insurancePremium: roundMoney(insurancePremium),
      savingsBlocked: 0,
      netAmount,
      channel: input.channel,
      registerType: registerType ?? null,
      structureId: contract.structureId,
      createdBy: input.requestedBy,
      entryDate: new Date(),
    });
  }
  await auditWrite({
    entityType: 'disbursements',
    entityId: disb[0]?.id ?? '',
    action: `disbursed.${input.channel}`,
  });
  return { id: disb[0]?.id ?? '', status: disb[0]?.status ?? 'echec' };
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
export async function listContracts(): Promise<{ contracts: ContractRow[]; summary: ContractsSummary }> {
  const db = getDb();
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
