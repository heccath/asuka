// Écritures automatiques de l'épargne (plan-finalisation D2) : retrait,
// intérêts, clôture. S'appuie sur le moteur `postEntry` (partie double,
// idempotent par sourceType + sourceId).
import { auditWrite } from '../db/audit.js';

import { postEntry } from './service.js';

const CAISSE_PAR_TYPE: Record<string, string> = {
  principale: '531000',
  agence: '532000',
  point_service: '533000',
  mobile: '534000',
};
const COMPTE_EPARGNE = '416000';
const COMPTE_INTERETS = '661000';
const COMPTE_ATTENTE = '471000';

function creditAccount(channel: string, registerType?: string | null): string {
  return channel === 'guichet' ? (CAISSE_PAR_TYPE[registerType ?? ''] ?? '531000') : COMPTE_ATTENTE;
}

/** Retrait : D 416 (compte client) / C caisse (ou 471 hors guichet). */
export async function postSavingsWithdrawalEntry(input: {
  txnId: string;
  amount: number;
  channel: string;
  registerType?: string | null;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'savings_txn',
    sourceId: input.txnId,
    lines: [
      { accountCode: COMPTE_EPARGNE, debit: input.amount, structureId: input.structureId },
      {
        accountCode: creditAccount(input.channel, input.registerType),
        credit: input.amount,
        structureId: input.structureId,
      },
    ],
    createdBy: input.createdBy,
  });
  await auditWrite({
    entityType: 'journal_entries',
    entityId: entry.id,
    action: 'posted.savings_withdrawal',
  });
  return { id: entry.id };
}

/** Intérêts crédités : D 661 (charge) / C 416 (compte client). */
export async function postSavingsInterestEntry(input: {
  accrualId: string;
  amount: number;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const entry = await postEntry({
    journal: 'operations_diverses',
    entryDate: input.entryDate,
    sourceType: 'savings_interest',
    sourceId: input.accrualId,
    lines: [
      { accountCode: COMPTE_INTERETS, debit: input.amount, structureId: input.structureId },
      { accountCode: COMPTE_EPARGNE, credit: input.amount, structureId: input.structureId },
    ],
    createdBy: input.createdBy,
  });
  await auditWrite({
    entityType: 'journal_entries',
    entityId: entry.id,
    action: 'posted.savings_interest',
  });
  return { id: entry.id };
}

/** Transfert interne : D 416 (total débité) / C 416 (montant reçu) / C 762 (commission). */
export async function postSavingsTransferEntry(input: {
  transferId: string;
  amount: number;
  fee: number;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const total = Math.round((input.amount + input.fee) * 100) / 100;
  const lines = [
    { accountCode: COMPTE_EPARGNE, debit: total, structureId: input.structureId },
    { accountCode: COMPTE_EPARGNE, credit: input.amount, structureId: input.structureId },
  ];
  if (input.fee > 0) {
    lines.push({ accountCode: '762000', credit: input.fee, structureId: input.structureId });
  }
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'internal_transfer',
    sourceId: input.transferId,
    lines,
    createdBy: input.createdBy,
  });
  await auditWrite({
    entityType: 'journal_entries',
    entityId: entry.id,
    action: 'posted.internal_transfer',
  });
  return { id: entry.id };
}
