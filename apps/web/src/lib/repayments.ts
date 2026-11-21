// Client remboursements (back-office) — /api/v1/repayments (repayments.controller).
// Gates serveur : remboursements.lire (liste), caisse.encaisser (encaissement),
// credits.lire (devis d'anticipation), credits.octroyer (anticipation, moratoire),
// credits.decider (rééchelonnement).
import { apiFetch } from './api';

export interface ApiRepayment {
  id: string;
  contractId: string;
  contractNo: string | null;
  amount: number;
  channel: string;
  lateInterest: number;
  createdAt: string;
}

export async function fetchRepayments(): Promise<ApiRepayment[]> {
  const res = await apiFetch<{ repayments: ApiRepayment[] }>('/api/v1/repayments');
  return res.repayments;
}

export type RepaymentChannel = 'guichet' | 'mobile_money' | 'carte' | 'virement' | 'hors_ligne';

export interface RepaymentResult {
  repaymentId: string;
  allocated: { installmentId: string; amount: number; lateInterest: number }[];
  excess: number;
  excessAllocation: string;
}

/** Encaisse un paiement et l'impute sur les échéances (caisse.encaisser). */
export async function recordRepaymentApi(input: {
  contractId: string;
  amount: number;
  channel: RepaymentChannel;
  registerId?: string;
  excessAllocation?: 'echeances_suivantes' | 'compte_attente';
  otpCode?: string;
  counterpartUser?: string;
}): Promise<RepaymentResult> {
  const res = await apiFetch<{ repayment: RepaymentResult }>('/api/v1/repayments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.repayment;
}

export interface EarlyRepaymentQuote {
  contractId: string;
  capitalOutstanding: number;
  interestToDate: number;
  totalDue: number;
  partial: boolean;
}

/** Devis de solde d'anticipation (credits.lire). */
export async function quoteEarlyRepaymentApi(contractId: string): Promise<EarlyRepaymentQuote> {
  const res = await apiFetch<{ quote: EarlyRepaymentQuote }>(
    `/api/v1/repayments/${contractId}/quote-early`
  );
  return res.quote;
}

/** Anticipation partielle (credits.octroyer) : réduit les échéances à venir. */
export async function partialEarlyRepaymentApi(
  contractId: string,
  input: {
    amount: number;
    channel?: 'guichet' | 'mobile_money' | 'carte' | 'virement';
    registerId?: string;
  }
): Promise<string> {
  const res = await apiFetch<{ repayment: { id: string } }>(
    `/api/v1/repayments/${contractId}/early`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.repayment.id;
}

/** Moratoire (credits.octroyer) : suspend les prochaines échéances. */
export async function requestMoratoriumApi(
  contractId: string,
  input: { months: number; reason: string }
): Promise<void> {
  await apiFetch(`/api/v1/repayments/${contractId}/moratorium`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Demande de rééchelonnement (credits.decider) — un seul par contrat. */
export async function requestReschedulingApi(
  contractId: string,
  input: { downPayment: number; months: number }
): Promise<{ id: string; status: string }> {
  const res = await apiFetch<{ rescheduling: { id: string; status: string } }>(
    `/api/v1/repayments/${contractId}/rescheduling`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.rescheduling;
}
