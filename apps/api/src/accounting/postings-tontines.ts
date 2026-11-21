// Écritures comptables des tontines (D4) : l'IMF détient les cotisations pour le
// compte des tontiniers (dette 418000) jusqu'à la levée.
//   - cotisation : D caisse | C 418000 (cotisation) [+ C 763000 (pénalité de retard)]
//   - levée      : D 418000 | C caisse
import { postEntry } from './service.js';

export const TONTINE_DEBT_ACCOUNT = '418000';
const PENALTY_ACCOUNT = '763000';

const CASH_ACCOUNT_BY_REGISTER: Record<string, string> = {
  principale: '531000',
  agence: '532000',
  point_service: '533000',
  mobile: '534000',
};

function cashAccount(registerType?: string | null): string {
  return CASH_ACCOUNT_BY_REGISTER[registerType ?? ''] ?? '531000';
}

export async function postTontineContributionEntry(input: {
  contributionId: string;
  amount: number;
  penalty: number;
  registerType?: string | null;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const total = input.amount + input.penalty;
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'tontine_contribution',
    sourceId: input.contributionId,
    lines: [
      {
        accountCode: cashAccount(input.registerType),
        debit: total,
        structureId: input.structureId,
      },
      { accountCode: TONTINE_DEBT_ACCOUNT, credit: input.amount, structureId: input.structureId },
      ...(input.penalty > 0
        ? [{ accountCode: PENALTY_ACCOUNT, credit: input.penalty, structureId: input.structureId }]
        : []),
    ],
    createdBy: input.createdBy,
  });
  return { id: entry.id };
}

export async function postTontineLevyEntry(input: {
  sessionId: string;
  amount: number;
  registerType?: string | null;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'tontine_levy',
    sourceId: input.sessionId,
    lines: [
      { accountCode: TONTINE_DEBT_ACCOUNT, debit: input.amount, structureId: input.structureId },
      {
        accountCode: cashAccount(input.registerType),
        credit: input.amount,
        structureId: input.structureId,
      },
    ],
    createdBy: input.createdBy,
  });
  return { id: entry.id };
}
