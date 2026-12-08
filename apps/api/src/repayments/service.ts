// Service Remboursements — Sprint 7–8 (US-C-29 → 36, US-O-02).
// Prisma pour le CRUD, getDb() pour les SQL functions (RLS).
import { sql } from 'drizzle-orm';

import { postRepaymentEntry } from '../accounting/service.js';
import { allocateInterestFirst } from '../common/repayment-allocation.js';
import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';
import { HttpError } from '../http-errors.js';
import { getRuleValue } from '../rules/rules.service.js';
import { depositToAccount, transferBetweenAccounts } from '../savings/service.js';

// ---------------------------------------------------------------------------
// Liste des remboursements (back-office) — remboursements.lire
// ---------------------------------------------------------------------------
export interface RepaymentRow {
  id: string;
  contractId: string;
  contractNo: string | null;
  amount: number;
  channel: string;
  lateInterest: number;
  createdAt: Date;
}

export async function listRepayments(limit = 200): Promise<RepaymentRow[]> {
  const prisma = getPrisma();
  const rows = await prisma.repayment.findMany({
    take: limit,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      contractId: true,
      contract: { select: { contractNo: true } },
      amount: true,
      channel: true,
      lateInterest: true,
      createdAt: true,
    },
  });
  return rows.map(r => ({
    id: r.id,
    contractId: r.contractId,
    contractNo: r.contract?.contractNo ?? null,
    amount: Number(r.amount),
    channel: r.channel,
    lateInterest: Number(r.lateInterest),
    createdAt: new Date(r.createdAt),
  }));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / 86400000));
}

/** Intérêts de retard : % par jour de retard (product_parameters 'penalite_retard'). */
async function lateRatePerDay(contractId: string, fallback: number): Promise<number> {
  const prisma = getPrisma();
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: { paramsSnapshot: true },
  });
  if (!contract) return fallback;
  const snap = (contract.paramsSnapshot as Record<string, unknown> | null) ?? {};
  const penalites = snap.penalites as { retard?: number } | undefined;
  return (penalites?.retard ?? fallback) / 100;
}

/** Échéances du contrat, dans l'ordre chronologique (échéancier initial). */
async function getInstallments(contractId: string) {
  const prisma = getPrisma();
  return prisma.installment.findMany({
    where: { schedule: { contractId } },
    select: {
      id: true,
      dueDate: true,
      principal: true,
      interest: true,
      fees: true,
      total: true,
      status: true,
      paidAmount: true,
    },
    orderBy: { dueDate: 'asc' },
  });
}

// ---------------------------------------------------------------------------
// US-C-30/31/32 — Encaisser un paiement (guichet, mobile money, virement)
// ---------------------------------------------------------------------------
export interface RecordRepaymentInput {
  contractId: string;
  amount: number;
  channel: 'guichet' | 'mobile_money' | 'carte' | 'virement' | 'hors_ligne';
  registerId?: string;
  excessAllocation?: 'echeances_suivantes' | 'compte_attente';
  clientUuid?: string;
  requestedBy: string;
  otpCode?: string;
  counterpartUser?: string;
}

export interface RepaymentResult {
  repaymentId: string;
  allocated: { installmentId: string; amount: number; lateInterest: number }[];
  excess: number;
  excessAllocation: string;
}

export async function recordRepayment(input: RecordRepaymentInput): Promise<RepaymentResult> {
  const prisma = getPrisma();
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new HttpError('Le montant encaissé doit être positif.', 400, 'bad_request');
  }
  const contract = await prisma.contract.findUnique({
    where: { id: input.contractId },
    select: { id: true, status: true, structureId: true },
  });
  if (!contract) throw new HttpError('Contrat inconnu.', 404, 'not_found');
  if (contract.status !== 'actif' && contract.status !== 'impaye') {
    throw new HttpError(
      `Remboursement refusé : contrat au statut « ${contract.status} ».`,
      409,
      'invalid_status'
    );
  }
  // BUG B22 (campagne de recette) : `contracts.status` passe à 'actif' dès
  // l'octroi, AVANT tout décaissement réel (le décaissement est une étape
  // distincte, tracée uniquement par `disbursements`) — sans ce contrôle,
  // un remboursement pouvait être enregistré pour de l'argent que
  // l'institution n'avait jamais effectivement remis au client. `execute`
  // (guichet, confirmé) ET `en_attente` (mobile money, fonds déjà envoyés
  // au client — seule la confirmation du fournisseur est en attente)
  // comptent tous deux comme réellement décaissés ; seul `planifie`
  // (réservation avant envoi) ne l'est pas encore.
  const disbursed = await prisma.disbursement.findFirst({
    where: { contractId: input.contractId, status: { in: ['execute', 'en_attente'] } },
    select: { id: true },
  });
  if (!disbursed) {
    throw new HttpError(
      'Remboursement refusé : ce contrat n’a jamais été décaissé.',
      409,
      'not_disbursed'
    );
  }

  let remaining = input.amount;
  const rate = await lateRatePerDay(input.contractId, 0.01);
  const now = new Date();
  const allocated: RepaymentResult['allocated'] = [];

  const list = await getInstallments(input.contractId);
  for (const inst of list) {
    if (remaining <= 0) break;
    if (inst.status === 'payee') continue;

    const dueTotal = Number(inst.total);
    const alreadyPaid = Number(inst.paidAmount);
    const outstanding = roundMoney(Math.max(0, dueTotal - alreadyPaid));
    if (outstanding <= 0) continue;

    const overdueDays = daysBetween(new Date(inst.dueDate), now);
    const lateInterest =
      inst.status === 'impayee' || inst.status === 'partielle'
        ? roundMoney(outstanding * rate * overdueDays)
        : 0;

    const toPay = roundMoney(outstanding + lateInterest);
    const pay = roundMoney(Math.min(remaining, toPay));
    const newPaid = roundMoney(alreadyPaid + pay);
    const newStatus = newPaid >= dueTotal ? 'payee' : newPaid > 0 ? 'partielle' : inst.status;

    await prisma.installment.update({
      where: { id: inst.id },
      data: {
        paidAmount: String(newPaid),
        status: newStatus,
        paidAt: newStatus === 'payee' ? now : null,
      },
    });
    allocated.push({
      installmentId: inst.id,
      amount: roundMoney(pay - Math.min(lateInterest, pay)),
      lateInterest: Math.min(lateInterest, pay),
    });
    remaining = roundMoney(remaining - pay);
  }

  const excess = remaining;

  const rep = await prisma.repayment.create({
    data: {
      contractId: input.contractId,
      installmentId: allocated[0]?.installmentId ?? null,
      amount: String(input.amount),
      channel: input.channel,
      excessAllocation: input.excessAllocation ?? 'echeances_suivantes',
      lateInterest: String(allocated.reduce((s, a) => s + a.lateInterest, 0)),
      clientUuid: input.clientUuid,
      createdBy: input.requestedBy,
    },
    select: { id: true },
  });

  // Guichet → opération de caisse tracée (US-O-02)
  if (input.channel === 'guichet' && input.registerId) {
    const { recordCashOperation } = await import('../cash/service.js');
    await recordCashOperation({
      registerId: input.registerId,
      type: 'encaissement',
      category: 'echeance',
      amount: input.amount,
      contractId: input.contractId,
      requestedBy: input.requestedBy,
      otpCode: input.otpCode,
      counterpartUser: input.counterpartUser,
      postAccounting: false,
    });
  }
  // SP10-T1 — écriture automatique détaillée
  const registerType = input.registerId
    ? await prisma.cashRegister.findUnique({
        where: { id: input.registerId },
        select: { type: true },
      })
    : undefined;
  await postRepaymentEntry({
    repaymentId: rep.id,
    contractId: input.contractId,
    amount: input.amount,
    channel: input.channel,
    registerType: registerType?.type ?? null,
    excess,
    excessAllocation: input.excessAllocation ?? 'echeances_suivantes',
    allocations: allocated,
    structureId: contract.structureId,
    createdBy: input.requestedBy,
    entryDate: new Date(),
  });
  await markContractSettledIfPaid(input.contractId);
  await auditWrite({ entityType: 'repayments', entityId: rep.id, action: 'created' });
  return {
    repaymentId: rep.id,
    allocated,
    excess,
    excessAllocation: input.excessAllocation ?? 'echeances_suivantes',
  };
}

/** Toutes les échéances (hors suspendues) soldées → le contrat passe à « solde ». */
async function markContractSettledIfPaid(contractId: string): Promise<void> {
  const r = await getDb().execute<{ open: number; total: number }>(sql`
    SELECT COUNT(*) FILTER (WHERE i.status NOT IN ('payee', 'suspendue'))::int AS open,
           COUNT(*)::int AS total
    FROM installments i JOIN loan_schedules s ON s.id = i.schedule_id
    WHERE s.contract_id = ${contractId}::uuid
  `);
  const row = r.rows[0];
  if (row && row.total > 0 && row.open === 0) {
    await getDb().execute(sql`
      UPDATE contracts SET status = 'solde', updated_at = now()
      WHERE id = ${contractId}::uuid AND status IN ('actif', 'impaye')
    `);
    await auditWrite({ entityType: 'contracts', entityId: contractId, action: 'settled' });
  }
}

// ---------------------------------------------------------------------------
// US-C-33 — Remboursement anticipé (total / partiel)
// ---------------------------------------------------------------------------
export interface EarlyRepaymentQuote {
  contractId: string;
  capitalOutstanding: number;
  interestToDate: number;
  totalDue: number;
  partial: boolean;
}

export async function quoteEarlyRepayment(contractId: string): Promise<EarlyRepaymentQuote> {
  const list = await getInstallments(contractId);
  // Capital restant dû et intérêts restant dus (DEC-A13) : le montant déjà
  // réglé sur une échéance (`paidAmount`) est imputé intérêts d'abord, puis
  // frais, puis capital — jamais au prorata des trois. Pour une échéance déjà
  // réglée en entier, le résultat est identique à l'ancien calcul prorata ;
  // seule une échéance partiellement réglée change de valeur.
  let capitalOutstanding = 0;
  let interestToDate = 0;
  for (const i of list) {
    const principal = Number(i.principal);
    const interest = Number(i.interest);
    const alloc = allocateInterestFirst(Number(i.paidAmount), {
      interest,
      fees: Number(i.fees),
      principal,
    });
    capitalOutstanding = roundMoney(
      capitalOutstanding + Math.max(0, principal - alloc.principalPaid)
    );
    interestToDate = roundMoney(interestToDate + Math.max(0, interest - alloc.interestPaid));
  }
  return {
    contractId,
    capitalOutstanding,
    interestToDate,
    totalDue: roundMoney(capitalOutstanding + interestToDate),
    partial: false,
  };
}

export interface EarlyRepaymentOptions {
  channel?: 'guichet' | 'mobile_money' | 'carte' | 'virement';
  registerId?: string;
}

export async function partialEarlyRepayment(
  contractId: string,
  amount: number,
  requestedBy: string,
  options: EarlyRepaymentOptions = {}
): Promise<{ id: string }> {
  const prisma = getPrisma();
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new HttpError('Le montant anticipé doit être positif.', 400, 'bad_request');
  }
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: { status: true, structureId: true },
  });
  if (!contract) throw new HttpError('Contrat inconnu.', 404, 'not_found');
  if (contract.status !== 'actif' && contract.status !== 'impaye') {
    throw new HttpError(
      `Anticipation refusée : contrat au statut « ${contract.status} ».`,
      409,
      'invalid_status'
    );
  }
  const list = await getInstallments(contractId);
  const totalRemaining = roundMoney(
    list.reduce((s, i) => s + Math.max(0, Number(i.total) - Number(i.paidAmount)), 0)
  );
  const ratio = totalRemaining > 0 ? amount / totalRemaining : 0;
  if (ratio >= 1) {
    throw new HttpError(
      'Anticipation partielle : le montant doit rester inférieur au solde — pour solder, encaissez le solde total.',
      422,
      'amount_too_high'
    );
  }
  for (const inst of list) {
    if (inst.status === 'payee') continue;
    const outstanding = Number(inst.total) - Number(inst.paidAmount);
    const reduction = roundMoney(outstanding * ratio);
    const newTotal = roundMoney(Number(inst.total) - reduction);
    await prisma.installment.update({
      where: { id: inst.id },
      data: {
        total: String(newTotal),
        principal: String(Math.max(0, Number(inst.principal) - reduction)),
      },
    });
  }
  const channel = options.channel ?? 'guichet';
  const rep = await prisma.repayment.create({
    data: {
      contractId,
      amount: String(amount),
      channel,
      createdBy: requestedBy,
    },
    select: { id: true },
  });
  // Le versement est réel : opération de caisse (guichet) + écriture comptable
  // (capital remboursé par anticipation = crédit du compte clients crédits).
  if (channel === 'guichet' && options.registerId) {
    const { recordCashOperation } = await import('../cash/service.js');
    await recordCashOperation({
      registerId: options.registerId,
      type: 'encaissement',
      category: 'echeance',
      amount,
      contractId,
      requestedBy,
      postAccounting: false,
    });
  }
  const registerType = options.registerId
    ? await prisma.cashRegister.findUnique({
        where: { id: options.registerId },
        select: { type: true },
      })
    : undefined;
  await postRepaymentEntry({
    repaymentId: rep.id,
    contractId,
    amount,
    channel,
    registerType: registerType?.type ?? null,
    excess: amount,
    excessAllocation: 'echeances_suivantes',
    allocations: [],
    structureId: contract.structureId,
    createdBy: requestedBy,
    entryDate: new Date(),
  });
  await auditWrite({ entityType: 'repayments', entityId: rep.id, action: 'early.partial' });
  return { id: rep.id };
}

// ---------------------------------------------------------------------------
// US-C-34 — Moratoire (suspension temporaire des échéances)
// ---------------------------------------------------------------------------
export interface MoratoriumInput {
  contractId: string;
  requestedBy: string;
  months: number;
  reason: string;
}

export async function requestMoratorium(
  input: MoratoriumInput
): Promise<{ id: string; status: string }> {
  const prisma = getPrisma();
  if (!Number.isInteger(input.months) || input.months < 1 || input.months > 12) {
    throw new HttpError('Durée du moratoire : 1 à 12 mois.', 400, 'bad_request');
  }
  if (input.reason.trim().length < 3) {
    throw new HttpError('Le motif du moratoire est obligatoire.', 400, 'bad_request');
  }
  const ct = await prisma.contract.findUnique({
    where: { id: input.contractId },
    select: { status: true },
  });
  if (!ct) throw new HttpError('Contrat inconnu.', 404, 'not_found');
  if (ct.status !== 'actif' && ct.status !== 'impaye') {
    throw new HttpError(
      `Moratoire refusé : contrat au statut « ${ct.status} ».`,
      409,
      'invalid_status'
    );
  }
  const list = await getInstallments(input.contractId);
  const future = list.filter(i => new Date(i.dueDate) >= new Date() && i.status !== 'payee');
  if (future.length === 0) {
    throw new HttpError('Aucune échéance à venir à suspendre.', 422, 'nothing_to_suspend');
  }
  for (const inst of future.slice(0, input.months)) {
    const d = new Date(inst.dueDate);
    d.setMonth(d.getMonth() + input.months);
    await prisma.installment.update({
      where: { id: inst.id },
      data: { status: 'suspendue', graceUntil: d },
    });
  }
  await auditWrite({
    entityType: 'contracts',
    entityId: input.contractId,
    action: 'moratorium.requested',
    after: { months: input.months, reason: input.reason.trim() },
  });
  return { id: input.contractId, status: 'suspendu' };
}

// ---------------------------------------------------------------------------
// US-C-35 — Dépôt d'épargne
// ---------------------------------------------------------------------------
export interface SavingsDepositInput {
  accountId: string;
  amount: number;
  channel: 'guichet' | 'mobile_money' | 'carte' | 'virement';
  requestedBy: string;
  registerId?: string;
}

export async function depositSavings(input: SavingsDepositInput): Promise<{ id: string }> {
  // Logique (caisse, écriture comptable, audit) dans savings/service.ts.
  const res = await depositToAccount(input);
  return { id: res.id };
}

// ---------------------------------------------------------------------------
// US-C-36 — Transfert interne entre clients
// ---------------------------------------------------------------------------
export interface InternalTransferInput {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  fee: number;
  requestedBy: string;
}

export async function internalTransfer(
  input: InternalTransferInput
): Promise<{ id: string; status: string }> {
  return transferBetweenAccounts(input);
}

// ---------------------------------------------------------------------------
// US-C-39 / SP7-T3 — Rééchelonnement (demande + approbation)
// ---------------------------------------------------------------------------
export interface ReschedulingInput {
  contractId: string;
  requestedBy: string;
  downPayment: number;
  months: number;
}

export async function requestRescheduling(
  input: ReschedulingInput
): Promise<{ id: string; status: string }> {
  const prisma = getPrisma();
  if (!Number.isFinite(input.downPayment) || input.downPayment < 0) {
    throw new HttpError('Apport invalide.', 400, 'bad_request');
  }
  const ct = await prisma.contract.findUnique({
    where: { id: input.contractId },
    select: { status: true, productId: true },
  });
  if (!ct) throw new HttpError('Contrat inconnu.', 404, 'not_found');
  if (ct.status !== 'actif' && ct.status !== 'impaye') {
    throw new HttpError(
      `Rééchelonnement refusé : contrat au statut « ${ct.status} ».`,
      409,
      'invalid_status'
    );
  }
  const existing = await prisma.rescheduling.findFirst({
    where: { contractId: input.contractId },
    orderBy: { counter: 'desc' },
    select: { counter: true },
  });
  // D7 (phase 5) : plafond branché sur la règle `credit.reechelonnements_max`
  // (portée produit, sinon globale) — 1 par défaut (US-C-39), inchangé tant
  // qu'aucune règle n'est configurée.
  const { max } = await getRuleValue('credit.reechelonnements_max', { productId: ct.productId });
  if ((existing?.counter ?? 0) >= max) {
    throw new HttpError(
      `Rééchelonnement au-delà du maximum (${max}) : refusé (US-C-39).`,
      409,
      'max_rescheduling'
    );
  }
  const rows = await prisma.rescheduling.create({
    data: {
      contractId: input.contractId,
      requestedBy: input.requestedBy,
      downPayment: String(input.downPayment),
      counter: (existing?.counter ?? 0) + 1,
    },
    select: { id: true, status: true },
  });
  await auditWrite({
    entityType: 'reschedulings',
    entityId: rows.id,
    action: 'requested',
  });
  return { id: rows.id, status: rows.status };
}
