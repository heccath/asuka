// Service Caisse — Sprint 5–6 (US-O-01 → 07, cash-management.md §3–4).
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { eq, inArray, sql } from 'drizzle-orm';

import {
  postBankMovementEntry,
  postCashTransferEntry,
  postGenericCashOpEntry,
} from '../accounting/service.js';
import { requireNotFrozen } from '../common/aml-guard.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import {
  cashClosures,
  cashCounts,
  cashOperations,
  cashRegisters,
  cashTransfers,
  clients,
  discrepancyProcedures,
} from '../db/schema.js';
import { HttpError } from '../http-errors.js';
import { getRuleValue } from '../rules/rules.service.js';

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
  const db = getDb();
  const reg = await db
    .select()
    .from(cashRegisters)
    .where(eq(cashRegisters.id, registerId))
    .limit(1);
  if (!reg[0]) throw new HttpError('Caisse inconnue.', 404, 'not_found');
  if (reg[0].status === 'ouverte')
    throw new HttpError('La caisse est déjà ouverte.', 409, 'conflict');

  if (fund > 0) {
    const fundOp = await db
      .insert(cashOperations)
      .values({
        registerId,
        type: 'retrait_banque',
        category: 'autre',
        amount: String(fund),
        status: 'validee',
        createdBy: openedBy,
      })
      .returning({ id: cashOperations.id });
    await postBankMovementEntry({
      opId: fundOp[0].id,
      type: 'retrait_banque',
      amount: fund,
      registerType: reg[0].type,
      structureId: reg[0].structureId,
      createdBy: openedBy,
      entryDate: new Date(),
    });
  }
  const updated = await db
    .update(cashRegisters)
    .set({ status: 'ouverte' })
    .where(eq(cashRegisters.id, registerId))
    .returning({ id: cashRegisters.id, status: cashRegisters.status });
  await auditWrite({ entityType: 'cash_registers', entityId: registerId, action: 'opened' });
  return { id: updated[0].id, status: updated[0].status };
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
  const db = getDb();
  const reg = await db
    .select()
    .from(cashRegisters)
    .where(eq(cashRegisters.id, input.registerId))
    .limit(1);
  if (!reg[0]) throw new HttpError('Caisse inconnue.', 404, 'not_found');
  if (reg[0].status !== 'ouverte')
    throw new HttpError('Caisse fermée : ouvrez la journée (US-O-01).', 409, 'conflict');

  // LCB-FT (phase 6) : un client gelé ne doit rien recevoir en sortie de
  // caisse (décaissement — remboursement, retrait d'épargne au guichet,
  // décaissement de crédit...). Un encaissement (argent qui ENTRE, ex. un
  // remboursement payé PAR le client) reste accepté : l'institution n'a pas
  // à refuser de réduire la créance d'un client sous gel.
  if (input.clientId && input.type === 'decaissement') {
    await requireNotFrozen(input.clientId);
  }

  // D7 (phase 5) — arbitrage opCap / règle : `cash_registers.op_cap` reste la
  // source quand il est configuré (comportement historique inchangé, aucune
  // régression sur les caisses déjà paramétrées). Sans lui (0, valeur par
  // défaut de la colonne), AUCUN plafond ne s'appliquait jamais — la règle
  // `caisse.plafond_operation` (globale ou par agence) comble ce trou plutôt
  // que de laisser une caisse non configurée sans double validation possible.
  let opCap = Number(reg[0].opCap);
  if (!(opCap > 0)) {
    const rule = await getRuleValue('caisse.plafond_operation', {
      structureId: reg[0].structureId,
    });
    opCap = rule.montant;
  }
  const overCap = opCap > 0 && input.amount > opCap;
  if (overCap && !input.otpCode) {
    const pending = await db
      .insert(cashOperations)
      .values({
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
      })
      .returning({
        id: cashOperations.id,
        status: cashOperations.status,
        receiptNo: cashOperations.receiptNo,
      });
    await auditWrite({
      entityType: 'cash_operations',
      entityId: pending[0].id,
      action: `cash.${input.type}.pending`,
    });
    return { id: pending[0].id, status: pending[0].status, requiresSecondValidation: true };
  }
  if (overCap) {
    if (!input.counterpartUser || input.counterpartUser === input.requestedBy) {
      throw new HttpError(
        'Double validation : une 2ᵉ personne distincte est requise (US-O-03).',
        403,
        'forbidden'
      );
    }
    const { verifyOtp } = await import('../auth/service.js');
    await verifyOtp(input.counterpartUser, 'operation_caisse', input.otpCode as string);
  }

  const receiptNo = await nextReceiptNo(input.registerId);
  const rows = await db
    .insert(cashOperations)
    .values({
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
    })
    .returning({
      id: cashOperations.id,
      status: cashOperations.status,
      receiptNo: cashOperations.receiptNo,
    });

  await auditWrite({
    entityType: 'cash_operations',
    entityId: rows[0].id,
    action: `cash.${input.type}`,
  });
  if (input.clientId) {
    await maybeDeclareCashOperation(input.clientId, rows[0].id, input.amount);
  }
  if (input.postAccounting !== false) {
    await postValidatedOperation({
      type: input.type,
      category: input.category,
      amount: input.amount,
      registerType: reg[0].type,
      structureId: reg[0].structureId,
      opId: rows[0].id,
      createdBy: input.requestedBy,
      entryDate: new Date(),
    });
  }
  return {
    id: rows[0].id,
    status: rows[0].status,
    receiptNo: rows[0].receiptNo,
    requiresSecondValidation: false,
  };
}

/**
 * LCB-FT (phase 6, CONF-LCB01-05) : une opération de caisse au nom d'un client
 * dont le montant atteint le seuil configuré (`aml.seuil_declaration_especes`,
 * global ou par agence) crée une alerte ('operation_anormale' — l'enum
 * `aml_alert_type` n'a pas de valeur dédiée « opération en espèces ») puis la
 * déclaration qui s'y rattache. `aml_alerts`/`aml_declarations` ne sont PAS
 * dans le schéma Drizzle (tables historiques, jamais portées) : SQL direct,
 * comme `reporting/service.ts` qui les LIT déjà.
 *
 * Avant ce branchement, rien n'alimentait jamais ces deux tables — l'enum
 * existait, le rapport réglementaire les lisait, mais aucune opération réelle
 * n'y était jamais tracée (plan-conformite.md, confirmé toujours vrai en
 * phase 6).
 */
async function maybeDeclareCashOperation(
  clientId: string,
  operationId: string,
  amount: number
): Promise<void> {
  const db = getDb();
  const clientRow = await db
    .select({ structureId: clients.structureId })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  const threshold = await getRuleValue('aml.seuil_declaration_especes', {
    structureId: clientRow[0]?.structureId ?? null,
  });
  if (!(amount >= threshold.montant)) return;
  const alert = await db.execute<{ id: string }>(sql`
    INSERT INTO aml_alerts (client_id, type, triggering_tx, status)
    VALUES (${clientId}::uuid, 'operation_anormale', ${operationId}::uuid, 'declaree')
    RETURNING id
  `);
  await db.execute(sql`
    INSERT INTO aml_declarations (alert_id, declared_to)
    VALUES (${alert.rows[0].id}::uuid, 'CENTIF')
  `);
  await auditWrite({
    entityType: 'aml_alerts',
    entityId: alert.rows[0].id,
    action: 'aml.declaration_auto',
    after: { clientId, operationId, amount, threshold: threshold.montant },
  });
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
    WHERE register_id = ${registerId}
      AND operation_date = (now() AT TIME ZONE 'UTC')::date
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
  const db = getDb();
  const op = await db
    .select()
    .from(cashOperations)
    .where(eq(cashOperations.id, input.operationId))
    .limit(1);
  if (!op[0]) throw new HttpError('Opération inconnue.', 404, 'not_found');
  if (op[0].status !== 'en_attente_double_validation') {
    throw new HttpError(`Validation impossible au statut « ${op[0].status} ».`, 409, 'conflict');
  }
  if (
    op[0].counterpartUser === input.counterpartUser ||
    op[0].createdBy === input.counterpartUser
  ) {
    throw new HttpError(
      "La 2ᵉ personne doit être distincte de l'auteur (US-O-03).",
      403,
      'forbidden'
    );
  }
  const { verifyOtp } = await import('../auth/service.js');
  await verifyOtp(input.counterpartUser, 'operation_caisse', input.otpCode);

  const receiptNo = await nextReceiptNo(op[0].registerId);
  const rows = await db
    .update(cashOperations)
    .set({
      status: 'validee',
      counterpartUser: input.counterpartUser,
      otpVerifiedAt: new Date(),
      receiptNo,
    })
    .where(eq(cashOperations.id, input.operationId))
    .returning({
      id: cashOperations.id,
      status: cashOperations.status,
      receiptNo: cashOperations.receiptNo,
    });

  const register = await db
    .select({ type: cashRegisters.type, structureId: cashRegisters.structureId })
    .from(cashRegisters)
    .where(eq(cashRegisters.id, op[0].registerId))
    .limit(1);
  if (op[0].category !== 'echeance' && op[0].category !== 'epargne') {
    await postValidatedOperation({
      type: op[0].type as 'encaissement' | 'decaissement' | 'depot_banque' | 'retrait_banque',
      category: op[0].category,
      amount: Number(op[0].amount),
      registerType: register[0]?.type ?? 'principale',
      structureId: register[0]?.structureId ?? null,
      opId: rows[0].id,
      createdBy: input.counterpartUser,
      entryDate: new Date(),
    });
  }
  await auditWrite({
    entityType: 'cash_operations',
    entityId: input.operationId,
    action: 'cash.operation.validated',
  });
  return { id: rows[0].id, status: rows[0].status, receiptNo: rows[0].receiptNo };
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
  const db = getDb();
  if (input.fromRegister === input.toRegister) {
    throw new HttpError('Transfert impossible vers la même caisse.', 400, 'bad_request');
  }
  const rows = await db
    .insert(cashTransfers)
    .values({
      fromRegister: input.fromRegister,
      toRegister: input.toRegister,
      amount: String(input.amount),
      transportRef: input.transportRef,
      createdBy: input.requestedBy,
    })
    .returning({ id: cashTransfers.id, status: cashTransfers.status });

  const regs = await db
    .select()
    .from(cashRegisters)
    .where(inArray(cashRegisters.id, [input.fromRegister, input.toRegister]));
  const byId = new Map(regs.map(r => [r.id, r]));
  await postCashTransferEntry({
    transferId: rows[0].id,
    amount: input.amount,
    fromRegisterType: byId.get(input.fromRegister)?.type,
    toRegisterType: byId.get(input.toRegister)?.type,
    structureId: byId.get(input.toRegister)?.structureId ?? null,
    createdBy: input.requestedBy,
    entryDate: new Date(),
  });
  await auditWrite({
    entityType: 'cash_transfers',
    entityId: rows[0].id,
    action: 'cash.transfer.created',
  });
  return { id: rows[0].id, status: rows[0].status };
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
    .limit(1);
  if (!reg[0]) throw new HttpError('Caisse inconnue.', 404, 'not_found');
  if (reg[0].status !== 'ouverte')
    throw new HttpError('Caisse fermée : aucune clôture à soumettre.', 409, 'conflict');

  const pendingOps = await db.execute<{ n: string }>(sql`
    SELECT COUNT(*)::text AS n FROM cash_operations
    WHERE register_id = ${input.registerId}
      AND status = 'en_attente_double_validation'
  `);
  if (Number(pendingOps.rows[0]?.n ?? '0') > 0) {
    throw new HttpError(
      'Des opérations au-delà du plafond attendent leur validation : validez-les avant de clôturer.',
      409,
      'conflict'
    );
  }
  for (const c of input.counts) {
    if (!(c.denomination > 0) || !Number.isInteger(c.quantity) || c.quantity < 0) {
      throw new HttpError(
        'Comptage invalide : coupure > 0 et quantité entière ≥ 0.',
        400,
        'bad_request'
      );
    }
  }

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
      AND operation_date = (now() AT TIME ZONE 'UTC')::date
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
  } catch (err) {
    // BUG-3-004 : le conflit d'unicité (register_id, closure_date) est déjà
    // absorbé par onConflictDoNothing → géré par le test `!rows[0]` ci-dessous.
    // Ici, on ne masque plus les autres erreurs (connexion, contrainte
    // inattendue…) derrière un faux 409 « clôture existe déjà » : on les
    // journalise et on les laisse remonter (500 explicite).
    console.error('[cash.submitClosure] échec INSERT cash_closures :', err);
    throw err;
  }
  if (!rows[0]) {
    throw new HttpError(
      "Une clôture existe déjà pour cette caisse aujourd'hui (US-O-08).",
      409,
      'conflict'
    );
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
  otpCode: string,
  justification?: string
): Promise<{ id: string; status: string; pvNo: string }> {
  const db = getDb();
  const closure = await db
    .select()
    .from(cashClosures)
    .where(eq(cashClosures.id, closureId))
    .limit(1);
  if (!closure[0]) throw new HttpError('Clôture inconnue.', 404, 'not_found');
  if (closure[0].status === 'validee')
    throw new HttpError('Clôture déjà validée.', 409, 'conflict');
  if (closure[0].createdBy === validatedBy) {
    throw new HttpError(
      'Séparation des tâches : le caissier ne peut pas valider sa clôture (US-O-10).',
      403,
      'forbidden'
    );
  }
  const hasDiscrepancy = Math.abs(Number(closure[0].discrepancy)) > 0.001;
  if (hasDiscrepancy) {
    if (!otpCode) throw new HttpError('otpCode est requis en cas d’écart.', 400, 'bad_request');
    const { verifyOtp } = await import('../auth/service.js');
    await verifyOtp(validatedBy, 'cloture_caisse', otpCode);
    await db
      .update(discrepancyProcedures)
      .set({
        procedureStatus: 'regularisee',
        otpVerifiedAt: new Date(),
        justification: justification?.trim() || null,
        resolvedBy: validatedBy,
      })
      .where(eq(discrepancyProcedures.closureId, closureId));
  }
  const pvNo = `PV-${String(closure[0].journalNo).padStart(6, '0')}`;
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
    .where(eq(cashRegisters.id, closure[0].registerId));
  await auditWrite({ entityType: 'cash_closures', entityId: closureId, action: 'validated' });
  return { id: rows[0].id, status: rows[0].status, pvNo: rows[0].pvNo ?? pvNo };
}

// ---------------------------------------------------------------------------
// Requêtes lecture + création (SC-BO-17 → 20)
// ---------------------------------------------------------------------------
export async function listRegisters(): Promise<unknown[]> {
  const db = getDb();
  return db.select().from(cashRegisters);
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
  const db = getDb();

  const created = await db
    .insert(cashRegisters)
    .values({
      structureId: input.structureId,
      type: (input.type ?? 'agence') as never,
      name: input.name.trim(),
      currencies: ['XOF'],
      fundFloor: String(input.fundFloor ?? 0),
      cashCap: String(input.cashCap ?? 0),
      opCap: String(input.opCap ?? 0),
      responsibleId: input.responsibleId ?? null,
      status: 'fermee',
    })
    .returning();

  await auditWrite({
    action: 'cash.register_created',
    entityType: 'cash_registers',
    entityId: created[0].id,
    after: { name: created[0].name, structureId: created[0].structureId },
  });
  return created[0];
}

export async function listOperations(registerId: string): Promise<unknown[]> {
  const db = getDb();
  return db.select().from(cashOperations).where(eq(cashOperations.registerId, registerId));
}

// ---------------------------------------------------------------------------
// D6 — Liste / détail des clôtures, liste des transferts
// ---------------------------------------------------------------------------
export interface ClosureFilter {
  registerId?: string;
  from?: string;
  to?: string;
}

export async function listClosures(filter: ClosureFilter = {}): Promise<unknown[]> {
  const db = getDb();
  const clauses = [sql`true`];
  if (filter.registerId) clauses.push(sql`c.register_id = ${filter.registerId}::uuid`);
  if (filter.from) clauses.push(sql`c.closure_date >= ${filter.from}::date`);
  if (filter.to) clauses.push(sql`c.closure_date <= ${filter.to}::date`);
  const rows = await db.execute(sql`
    SELECT c.id, c.register_id AS "registerId", r.name AS "registerName",
           c.closure_date::text AS "closureDate", c.journal_no AS "journalNo",
           c.theoretical_balance::float8 AS "theoreticalBalance",
           c.counted_balance::float8 AS "countedBalance",
           c.discrepancy::float8 AS discrepancy, c.status, c.pv_no AS "pvNo",
           c.created_by AS "createdBy", c.validated_by AS "validatedBy",
           p.type AS "discrepancyType", p.procedure_status AS "procedureStatus",
           p.justification
    FROM cash_closures c
    JOIN cash_registers r ON r.id = c.register_id
    LEFT JOIN discrepancy_procedures p ON p.closure_id = c.id
    WHERE ${sql.join(clauses, sql` AND `)}
    ORDER BY c.closure_date DESC, c.created_at DESC
    LIMIT 200
  `);
  return rows.rows;
}

export async function getClosure(closureId: string): Promise<unknown> {
  const db = getDb();
  const rows = (await listClosures({})) as { id: string }[];
  const closure = rows.find(r => r.id === closureId);
  if (!closure) throw new HttpError('Clôture inconnue.', 404, 'not_found');
  const counts = await db
    .select({
      denomination: cashCounts.denomination,
      quantity: cashCounts.quantity,
      amount: cashCounts.amount,
    })
    .from(cashCounts)
    .where(eq(cashCounts.closureId, closureId));
  return {
    ...closure,
    counts: counts.map(c => ({
      denomination: Number(c.denomination),
      quantity: c.quantity,
      amount: Number(c.amount),
    })),
  };
}

export async function listTransfers(): Promise<unknown[]> {
  const db = getDb();
  return db
    .select()
    .from(cashTransfers)
    .orderBy(sql`created_at desc`)
    .limit(200);
}
