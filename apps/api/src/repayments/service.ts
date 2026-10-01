// Service Remboursements — Sprint 7–8 (US-C-29 → 36, US-O-02).
// Prisma pour le CRUD, getDb() pour les SQL functions (RLS).
import {
  postInternalTransferEntry,
  postRepaymentEntry,
  postSavingsDepositEntry,
} from '../accounting/service.js';
import { auditWrite } from '../db/audit.js';
import { getPrisma } from '../db/context.js';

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
  const contract = await prisma.contract.findUnique({
    where: { id: input.contractId },
    select: { id: true, status: true, structureId: true },
  });
  if (!contract) throw new Error('Contrat inconnu.');
  if (contract.status !== 'actif' && contract.status !== 'impaye') {
    throw new Error(`Remboursement refusé : contrat au statut « ${contract.status} ».`);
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
  await auditWrite({ entityType: 'repayments', entityId: rep.id, action: 'created' });
  return {
    repaymentId: rep.id,
    allocated,
    excess,
    excessAllocation: input.excessAllocation ?? 'echeances_suivantes',
  };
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
  const capitalOutstanding = roundMoney(
    list.reduce(
      (s, i) =>
        s +
        (Number(i.principal) -
          Number(i.paidAmount) * (Number(i.principal) / Math.max(Number(i.total), 1))),
      0
    )
  );
  const interestToDate = roundMoney(
    list.reduce(
      (s, i) =>
        s +
        (Number(i.interest) -
          Number(i.paidAmount) * (Number(i.interest) / Math.max(Number(i.total), 1))),
      0
    )
  );
  return {
    contractId,
    capitalOutstanding,
    interestToDate,
    totalDue: roundMoney(capitalOutstanding + interestToDate),
    partial: false,
  };
}

export async function partialEarlyRepayment(
  contractId: string,
  amount: number,
  requestedBy: string
): Promise<{ id: string }> {
  const prisma = getPrisma();
  const list = await getInstallments(contractId);
  const totalRemaining = roundMoney(
    list.reduce((s, i) => s + Math.max(0, Number(i.total) - Number(i.paidAmount)), 0)
  );
  const ratio = totalRemaining > 0 ? amount / totalRemaining : 0;
  if (ratio >= 1) {
    throw new Error('Anticipation partielle : montant inférieur au solde requis.');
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
  const rep = await prisma.repayment.create({
    data: {
      contractId,
      amount: String(amount),
      channel: 'guichet',
      createdBy: requestedBy,
    },
    select: { id: true },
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
  const list = await getInstallments(input.contractId);
  const future = list.filter(i => new Date(i.dueDate) >= new Date());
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
  const prisma = getPrisma();
  const account = await prisma.savingsAccount.findUnique({
    where: { id: input.accountId },
    select: { id: true, balance: true },
  });
  if (!account) throw new Error("Compte d'épargne inconnu.");

  const txn = await prisma.savingsTransaction.create({
    data: {
      accountId: input.accountId,
      type: 'depot',
      amount: String(input.amount),
      channel: input.channel,
      createdBy: input.requestedBy,
    },
    select: { id: true },
  });
  await prisma.savingsAccount.update({
    where: { id: input.accountId },
    data: { balance: String(roundMoney(Number(account.balance) + input.amount)) },
  });

  if (input.channel === 'guichet' && input.registerId) {
    const { recordCashOperation } = await import('../cash/service.js');
    await recordCashOperation({
      registerId: input.registerId,
      type: 'encaissement',
      category: 'epargne',
      amount: input.amount,
      accountId: input.accountId,
      requestedBy: input.requestedBy,
      postAccounting: false,
    });
  }
  // SP10-T1 — écriture automatique épargne
  const registerType = input.registerId
    ? await prisma.cashRegister.findUnique({
        where: { id: input.registerId },
        select: { type: true, structureId: true },
      })
    : undefined;
  await postSavingsDepositEntry({
    txnId: txn.id,
    amount: input.amount,
    channel: input.channel,
    registerType: registerType?.type ?? null,
    structureId: registerType?.structureId ?? null,
    createdBy: input.requestedBy,
    entryDate: new Date(),
  });
  await auditWrite({ entityType: 'savings_transactions', entityId: txn.id, action: 'deposit' });
  return { id: txn.id };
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
  const prisma = getPrisma();
  if (input.fromAccountId === input.toAccountId) {
    throw new Error('Transfert impossible vers le même compte.');
  }
  const from = await prisma.savingsAccount.findUnique({
    where: { id: input.fromAccountId },
    select: { id: true, balance: true },
  });
  const to = await prisma.savingsAccount.findUnique({
    where: { id: input.toAccountId },
    select: { id: true, balance: true },
  });
  if (!from || !to) throw new Error("Compte d'épargne inconnu.");

  const totalDebit = roundMoney(input.amount + input.fee);
  if (Number(from.balance) < totalDebit) {
    throw new Error('Solde insuffisant pour le transfert (montant + commission).');
  }

  const receiptRef = `TRF-${Date.now()}`;
  const debit = await prisma.savingsTransaction.create({
    data: {
      accountId: input.fromAccountId,
      type: 'transfert',
      amount: String(totalDebit),
      channel: 'guichet',
      receiptRef,
      createdBy: input.requestedBy,
    },
    select: { id: true },
  });
  const credit = await prisma.savingsTransaction.create({
    data: {
      accountId: input.toAccountId,
      type: 'transfert',
      amount: String(input.amount),
      channel: 'guichet',
      receiptRef,
      createdBy: input.requestedBy,
    },
    select: { id: true },
  });
  await prisma.savingsAccount.update({
    where: { id: input.fromAccountId },
    data: { balance: String(roundMoney(Number(from.balance) - totalDebit)) },
  });
  await prisma.savingsAccount.update({
    where: { id: input.toAccountId },
    data: { balance: String(roundMoney(Number(to.balance) + input.amount)) },
  });
  const transfer = await prisma.internalTransfer.create({
    data: {
      fromAccountId: input.fromAccountId,
      toAccountId: input.toAccountId,
      amount: String(input.amount),
      fee: String(input.fee),
      status: 'execute',
      debitTxnId: debit.id,
      creditTxnId: credit.id,
      createdBy: input.requestedBy,
    },
    select: { id: true, status: true },
  });
  await postInternalTransferEntry({
    transferId: transfer.id,
    amount: input.amount,
    fee: input.fee,
    createdBy: input.requestedBy,
    entryDate: new Date(),
  });
  await auditWrite({
    entityType: 'internal_transfers',
    entityId: transfer.id,
    action: 'executed',
  });
  return { id: transfer.id, status: transfer.status };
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
  const existing = await prisma.rescheduling.findFirst({
    where: { contractId: input.contractId },
    orderBy: { counter: 'desc' },
    select: { counter: true },
  });
  if ((existing?.counter ?? 0) >= 1) {
    throw new Error('Rééchelonnement au-delà du maximum (1 par défaut) : refusé (US-C-39).');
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
