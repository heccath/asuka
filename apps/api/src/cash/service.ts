// Service Caisse — Sprint 5–6 (US-O-01 → 07, cash-management.md §3–4).
// Prisma pour le CRUD, getDb() pour les SQL functions (RLS).
import { eq, sql } from 'drizzle-orm';

import {
  postBankMovementEntry,
  postCashTransferEntry,
  postGenericCashOpEntry,
} from '../accounting/service.js';
import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma, getTenantId } from '../db/context.js';
import {
  cashClosures,
  cashCounts,
  cashRegisters,
  discrepancyProcedures,
} from '../db/schema.js';

function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------------
// US-O-01 — Ouvrir la journée de caisse
// ---------------------------------------------------------------------------
export async function openRegister(
  registerId: string,
  openedBy: string,
  fund: number
): Promise<{ id: string; status: string }> {
  const prisma = getPrisma();
  const reg = await prisma.cashRegister.findUnique({ where: { id: registerId } });
  if (!reg) throw new Error('Caisse inconnue.');
  if (reg.status === 'ouverte') throw new Error('La caisse est déjà ouverte.');

  if (fund > 0) {
    const fundOp = await prisma.cashOperation.create({
      data: {
        tenantId: reg.tenantId,
        registerId,
        type: 'retrait_banque',
        category: 'autre',
        amount: String(fund),
        status: 'validee',
        createdBy: openedBy,
      },
      select: { id: true },
    });
    await postBankMovementEntry({
      opId: fundOp.id,
      type: 'retrait_banque',
      amount: fund,
      registerType: reg.type,
      structureId: reg.structureId,
      createdBy: openedBy,
      entryDate: new Date(),
    });
  }
  const updated = await prisma.cashRegister.update({
    where: { id: registerId },
    data: { status: 'ouverte' },
    select: { id: true, status: true },
  });
  await auditWrite({ entityType: 'cash_registers', entityId: registerId, action: 'opened' });
  return { id: updated.id, status: updated.status };
}

// ---------------------------------------------------------------------------
// US-O-02/03 — Opération de caisse (encaissement / décaissement)
// ---------------------------------------------------------------------------
export interface CashOpInput {
  registerId: string;
  type: 'encaissement' | 'decaissement' | 'depot_banque' | 'retrait_banque';
  category: 'echeance' | 'epargne' | 'tontine' | 'caution' | 'frais' | 'credit' | 'autre';
  amount: number;
  clientId?: string;
  contractId?: string;
  accountId?: string;
  requestedBy: string;
  counterpartUser?: string;
  otpCode?: string;
  postAccounting?: boolean;
}

export interface CashOpResult {
  id: string;
  status: string;
  receiptNo?: string | null;
  requiresSecondValidation: boolean;
}

export async function recordCashOperation(input: CashOpInput): Promise<CashOpResult> {
  const prisma = getPrisma();
  const reg = await prisma.cashRegister.findUnique({ where: { id: input.registerId } });
  if (!reg) throw new Error('Caisse inconnue.');
  if (reg.status !== 'ouverte') throw new Error('Caisse fermée : ouvrez la journée (US-O-01).');

  const opCap = Number(reg.opCap);
  const overCap = opCap > 0 && input.amount > opCap;
  if (overCap && !input.otpCode) {
    const pending = await prisma.cashOperation.create({
      data: {
        tenantId: reg.tenantId,
        registerId: input.registerId,
        type: input.type,
        category: input.category,
        amount: String(input.amount),
        clientId: input.clientId,
        contractId: input.contractId,
        accountId: input.accountId,
        counterpartUser: input.requestedBy,
        status: 'en_attente_double_validation',
        createdBy: input.requestedBy,
      },
      select: { id: true, status: true, receiptNo: true },
    });
    await auditWrite({
      entityType: 'cash_operations',
      entityId: pending.id,
      action: `cash.${input.type}.pending`,
    });
    return { id: pending.id, status: pending.status, requiresSecondValidation: true };
  }
  if (overCap) {
    if (!input.counterpartUser || input.counterpartUser === input.requestedBy) {
      throw new Error('Double validation : une 2ᵉ personne distincte est requise (US-O-03).');
    }
    const { verifyOtp } = await import('../auth/service.js');
    await verifyOtp(input.counterpartUser, 'operation_caisse', input.otpCode as string);
  }

  const receiptNo = await nextReceiptNo(input.registerId);

  const rows = await prisma.cashOperation.create({
    data: {
      tenantId: reg.tenantId,
      registerId: input.registerId,
      type: input.type,
      category: input.category,
      amount: String(input.amount),
      clientId: input.clientId,
      contractId: input.contractId,
      accountId: input.accountId,
      counterpartUser: input.counterpartUser,
      status: 'validee',
      receiptNo,
      createdBy: input.requestedBy,
    },
    select: { id: true, status: true, receiptNo: true },
  });
  await auditWrite({
    entityType: 'cash_operations',
    entityId: rows.id,
    action: `cash.${input.type}`,
  });
  if (input.postAccounting !== false) {
    await postValidatedOperation({
      type: input.type,
      category: input.category,
      amount: input.amount,
      registerType: reg.type,
      structureId: reg.structureId,
      opId: rows.id,
      createdBy: input.requestedBy,
      entryDate: new Date(),
    });
  }
  return { id: rows.id, status: rows.status, receiptNo: rows.receiptNo, requiresSecondValidation: false };
}

async function postValidatedOperation(input: {
  type: 'encaissement' | 'decaissement' | 'depot_banque' | 'retrait_banque';
  category: string;
  amount: number;
  registerType: string;
  structureId: string | null;
  opId: string;
  createdBy: string;
  entryDate: Date;
}): Promise<void> {
  if (input.type === 'depot_banque' || input.type === 'retrait_banque') {
    await postBankMovementEntry({
      opId: input.opId,
      type: input.type,
      amount: input.amount,
      registerType: input.registerType,
      structureId: input.structureId,
      createdBy: input.createdBy,
      entryDate: input.entryDate,
    });
    return;
  }
  await postGenericCashOpEntry({
    opId: input.opId,
    type: input.type,
    category: input.category,
    amount: input.amount,
    registerType: input.registerType,
    structureId: input.structureId,
    createdBy: input.createdBy,
    entryDate: input.entryDate,
  });
}

async function nextReceiptNo(registerId: string): Promise<string> {
  const db = getDb();
  const rows = await db.execute<{ n: string }>(sql`
    SELECT COALESCE(MAX(CAST(receipt_no AS BIGINT)), 0) + 1 AS n
    FROM cash_operations
    WHERE register_id = ${registerId} AND operation_date = CURRENT_DATE
  `);
  const n = rows.rows[0]?.n ?? '1';
  return String(n).padStart(6, '0');
}

// ---------------------------------------------------------------------------
// US-O-03 — Valider une opération en attente de double validation
// ---------------------------------------------------------------------------
export interface ValidateOpInput {
  operationId: string;
  counterpartUser: string;
  otpCode: string;
}

export async function validatePendingOperation(
  input: ValidateOpInput
): Promise<{ id: string; status: string; receiptNo?: string | null }> {
  const prisma = getPrisma();
  const op = await prisma.cashOperation.findUnique({ where: { id: input.operationId } });
  if (!op) throw new Error('Opération inconnue.');
  if (op.status !== 'en_attente_double_validation') {
    throw new Error(`Validation impossible au statut « ${op.status} ».`);
  }
  if (op.counterpartUser === input.counterpartUser) {
    throw new Error('La 2ᵉ personne doit être distincte de l\'auteur (US-O-03).');
  }
  const { verifyOtp } = await import('../auth/service.js');
  await verifyOtp(input.counterpartUser, 'operation_caisse', input.otpCode);

  const receiptNo = await nextReceiptNo(op.registerId);
  const rows = await prisma.cashOperation.update({
    where: { id: input.operationId },
    data: {
      status: 'validee',
      counterpartUser: input.counterpartUser,
      otpVerifiedAt: new Date(),
      receiptNo,
    },
    select: { id: true, status: true, receiptNo: true },
  });
  const register = await prisma.cashRegister.findUnique({
    where: { id: op.registerId },
    select: { type: true, structureId: true },
  });
  if (op.category !== 'echeance' && op.category !== 'epargne') {
    await postValidatedOperation({
      type: op.type as 'encaissement' | 'decaissement' | 'depot_banque' | 'retrait_banque',
      category: op.category,
      amount: Number(op.amount),
      registerType: register?.type ?? 'principale',
      structureId: register?.structureId ?? null,
      opId: rows.id,
      createdBy: input.counterpartUser,
      entryDate: new Date(),
    });
  }
  await auditWrite({
    entityType: 'cash_operations',
    entityId: input.operationId,
    action: 'cash.operation.validated',
  });
  return { id: rows.id, status: rows.status, receiptNo: rows.receiptNo };
}

// ---------------------------------------------------------------------------
// US-O-04/05 — Dépôt / retrait banque
// ---------------------------------------------------------------------------
export async function bankDeposit(
  registerId: string,
  amount: number,
  requestedBy: string,
  otpCode?: string,
  counterpartUser?: string
): Promise<{ id: string }> {
  return recordCashOperation({
    registerId,
    type: 'depot_banque',
    category: 'autre',
    amount,
    requestedBy,
    otpCode,
    counterpartUser,
  });
}

export async function bankWithdrawal(
  registerId: string,
  amount: number,
  requestedBy: string,
  otpCode?: string,
  counterpartUser?: string
): Promise<{ id: string }> {
  return recordCashOperation({
    registerId,
    type: 'retrait_banque',
    category: 'autre',
    amount,
    requestedBy,
    otpCode,
    counterpartUser,
  });
}

// ---------------------------------------------------------------------------
// US-O-06 — Transfert entre caisses
// ---------------------------------------------------------------------------
export interface TransferInput {
  fromRegister: string;
  toRegister: string;
  amount: number;
  requestedBy: string;
  transportRef?: string;
}

export async function transferBetweenRegisters(
  input: TransferInput
): Promise<{ id: string; status: string }> {
  const prisma = getPrisma();
  if (input.fromRegister === input.toRegister) {
    throw new Error('Transfert impossible vers la même caisse.');
  }
  const rows = await prisma.cashTransfer.create({
    data: {
      fromRegister: input.fromRegister,
      toRegister: input.toRegister,
      amount: String(input.amount),
      transportRef: input.transportRef,
      createdBy: input.requestedBy,
    },
    select: { id: true, status: true },
  });
  const regs = await prisma.cashRegister.findMany({
    where: { id: { in: [input.fromRegister, input.toRegister] } },
    select: { id: true, type: true, structureId: true },
  });
  const byId = new Map(regs.map(r => [r.id, r]));
  await postCashTransferEntry({
    transferId: rows.id,
    amount: input.amount,
    fromRegisterType: byId.get(input.fromRegister)?.type,
    toRegisterType: byId.get(input.toRegister)?.type,
    structureId: byId.get(input.toRegister)?.structureId ?? null,
    createdBy: input.requestedBy,
    entryDate: new Date(),
  });
  await auditWrite({
    entityType: 'cash_transfers',
    entityId: rows.id,
    action: 'cash.transfer.created',
  });
  return { id: rows.id, status: rows.status };
}

// ---------------------------------------------------------------------------
// SP8-T1 — Clôture de caisse (US-O-08 → 11, cash-management.md §6)
// ---------------------------------------------------------------------------
export interface CashCountLine {
  denomination: number;
  quantity: number;
}

export interface SubmitClosureInput {
  registerId: string;
  counts: CashCountLine[];
  requestedBy: string;
}

export interface ClosureResult {
  id: string;
  theoreticalBalance: number;
  countedBalance: number;
  discrepancy: number;
  status: string;
  requiresSupervisor: boolean;
}

export async function submitClosure(input: SubmitClosureInput): Promise<ClosureResult> {
  const db = getDb();
  const reg = await db
    .select()
    .from(cashRegisters)
    .where(eq(cashRegisters.id, input.registerId))
    .limit(1)
    .then(r => r[0]);
  if (!reg) throw new Error('Caisse inconnue.');
  if (reg.status !== 'ouverte') throw new Error('Caisse fermée : aucune clôture à soumettre.');

  const countedBalance = roundMoney(
    input.counts.reduce((s, c) => s + c.denomination * c.quantity, 0)
  );
  const theoretical = await db.execute<{ total: string }>(sql`
    SELECT COALESCE(SUM(
      CASE WHEN type = 'encaissement' THEN amount
           WHEN type = 'decaissement' THEN -amount
           WHEN type = 'retrait_banque' THEN amount
           WHEN type = 'depot_banque' THEN -amount
           ELSE 0 END), 0)::text AS total
    FROM cash_operations
    WHERE register_id = ${input.registerId}
      AND operation_date = CURRENT_DATE
      AND status = 'validee'
  `);
  const theoreticalBalance = roundMoney(Number(theoretical.rows[0]?.total ?? '0'));
  const discrepancy = roundMoney(countedBalance - theoreticalBalance);

  const jn = await db.execute<{ n: string }>(sql`
    SELECT COALESCE(MAX(journal_no), 0) + 1 AS n
    FROM cash_closures WHERE register_id = ${input.registerId}
  `);

  let rows;
  try {
    rows = await db
      .insert(cashClosures)
      .values({
        registerId: input.registerId,
        closureDate: new Date(),
        journalNo: Number(jn.rows[0]?.n ?? '1'),
        theoreticalBalance: String(theoreticalBalance),
        countedBalance: String(countedBalance),
        discrepancy: String(discrepancy),
        status: 'soumise',
        createdBy: input.requestedBy,
      })
      .onConflictDoNothing({
        target: [cashClosures.registerId, cashClosures.closureDate],
      })
      .returning({ id: cashClosures.id, status: cashClosures.status });
  } catch {
    throw new Error('Une clôture existe déjà pour cette caisse aujourd\'hui (US-O-08).');
  }
  if (!rows[0]) {
    throw new Error('Une clôture existe déjà pour cette caisse aujourd\'hui (US-O-08).');
  }

  if (input.counts.length > 0) {
    for (const c of input.counts) {
      await db.insert(cashCounts).values({
        closureId: rows[0].id,
        denomination: String(c.denomination),
        quantity: c.quantity,
        amount: String(c.denomination * c.quantity),
      });
    }
  }

  const hasDiscrepancy = Math.abs(discrepancy) > 0.001;
  if (hasDiscrepancy) {
    await db.insert(discrepancyProcedures).values({
      closureId: rows[0].id,
      type: discrepancy > 0 ? 'excedent' : 'deficit',
      createdBy: input.requestedBy,
    });
  }
  await auditWrite({ entityType: 'cash_closures', entityId: rows[0].id, action: 'submitted' });
  return {
    id: rows[0].id,
    theoreticalBalance,
    countedBalance,
    discrepancy,
    status: rows[0].status,
    requiresSupervisor: hasDiscrepancy,
  };
}

export async function validateClosure(
  closureId: string,
  validatedBy: string,
  otpCode: string
): Promise<{ id: string; status: string; pvNo: string }> {
  const db = getDb();
  const closure = await db
    .select()
    .from(cashClosures)
    .where(eq(cashClosures.id, closureId))
    .limit(1)
    .then(r => r[0]);
  if (!closure) throw new Error('Clôture inconnue.');
  if (closure.status === 'validee') throw new Error('Clôture déjà validée.');
  if (closure.createdBy === validatedBy) {
    throw new Error('Séparation des tâches : le caissier ne peut pas valider sa clôture (US-O-10).');
  }
  const hasDiscrepancy = Math.abs(Number(closure.discrepancy)) > 0.001;
  if (hasDiscrepancy) {
    const { verifyOtp } = await import('../auth/service.js');
    await verifyOtp(validatedBy, 'cloture_caisse', otpCode);
    await db
      .update(discrepancyProcedures)
      .set({ procedureStatus: 'regularisee', otpVerifiedAt: new Date() })
      .where(eq(discrepancyProcedures.closureId, closureId));
  }
  const pvNo = `PV-${String(closure.journalNo).padStart(6, '0')}`;
  const rows = await db
    .update(cashClosures)
    .set({
      status: 'validee',
      validatedBy,
      otpVerifiedAt: hasDiscrepancy ? new Date() : null,
      pvNo,
    })
    .where(eq(cashClosures.id, closureId))
    .returning({ id: cashClosures.id, status: cashClosures.status, pvNo: cashClosures.pvNo });
  await db
    .update(cashRegisters)
    .set({ status: 'fermee', updatedAt: new Date() })
    .where(eq(cashRegisters.id, closure.registerId));
  await auditWrite({ entityType: 'cash_closures', entityId: closureId, action: 'validated' });
  return { id: rows[0].id, status: rows[0].status, pvNo: rows[0].pvNo ?? pvNo };
}

// ---------------------------------------------------------------------------
// Requêtes lecture (SC-BO-17 → 20)
// ---------------------------------------------------------------------------
export async function listRegisters(): Promise<unknown[]> {
  const prisma = getPrisma();
  return prisma.cashRegister.findMany();
}

export interface CreateRegisterInput {
  name: string;
  structureId: string;
  type?: string;
  fundFloor?: number;
  cashCap?: number;
  opCap?: number;
  responsibleId?: string | null;
}

export async function createRegister(input: CreateRegisterInput): Promise<unknown> {
  const prisma = getPrisma();
  const tenantId = await getTenantId();

  const created = await prisma.cashRegister.create({
    data: {
      tenantId,
      structureId: input.structureId,
      type: (input.type ?? 'agence') as never,
      name: input.name.trim(),
      currencies: ['XOF'],
      fundFloor: String(input.fundFloor ?? 0),
      cashCap: String(input.cashCap ?? 0),
      opCap: String(input.opCap ?? 0),
      responsibleId: input.responsibleId ?? null,
      status: 'fermee',
    },
  });
  await auditWrite({
    action: 'cash.register_created',
    entityType: 'cash_registers',
    entityId: created.id,
    after: { name: created.name, structureId: created.structureId },
  });
  return created;
}

export async function listOperations(registerId: string): Promise<unknown[]> {
  const prisma = getPrisma();
  return prisma.cashOperation.findMany({
    where: { registerId },
    orderBy: { createdAt: 'desc' },
  });
}
