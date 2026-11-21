// Client caisses (test direction) — branchement de la gestion des caisses sur
// l'API réelle /api/v1/cash/* :
//   GET  /api/v1/cash/registers  (caisse.lire)
//   POST /api/v1/cash/registers  (caisse.creer — DG)
// Une caisse est rattachée à une agence (structure_id) — création depuis la
// page /bo/agences.
import { apiFetch } from './api';

export interface ApiCashRegister {
  id: string;
  name: string;
  type: string;
  structureId: string;
  status: string;
  fundFloor: string;
  cashCap: string;
  opCap: string;
}

export interface ApiCashOperation {
  id: string;
  registerId: string;
  operationDate: string;
  type: string;
  category: string;
  amount: string;
  status: string;
  receiptNo: string | null;
  clientId: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export async function fetchCashRegisters(): Promise<ApiCashRegister[]> {
  const res = await apiFetch<{ registers: ApiCashRegister[] }>('/api/v1/cash/registers');
  return res.registers;
}

export async function fetchCashOperations(registerId: string): Promise<ApiCashOperation[]> {
  const res = await apiFetch<{ operations: ApiCashOperation[] }>(
    `/api/v1/cash/registers/${registerId}/ops`
  );
  return res.operations;
}

export async function openCashRegisterApi(registerId: string, fund: number): Promise<void> {
  await apiFetch(`/api/v1/cash/registers/${registerId}/open`, {
    method: 'POST',
    body: JSON.stringify({ fund }),
  });
}

export async function recordCashOperationApi(input: {
  registerId: string;
  type: 'encaissement' | 'decaissement' | 'depot_banque' | 'retrait_banque';
  category: string;
  amount: number;
}): Promise<{ id: string; status: string; requiresSecondValidation: boolean }> {
  const res = await apiFetch<{
    operation: { id: string; status: string; requiresSecondValidation: boolean };
  }>('/api/v1/cash/operations', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.operation;
}

export async function createCashRegisterApi(input: {
  name: string;
  structureId: string;
  fundFloor?: number;
  cashCap?: number;
  opCap?: number;
}): Promise<ApiCashRegister> {
  const res = await apiFetch<{ register: ApiCashRegister }>('/api/v1/cash/registers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.register;
}

// ---------------------------------------------------------------------------
// D6 — validations, clôtures, transferts
// ---------------------------------------------------------------------------
export interface ApiCashClosure {
  id: string;
  registerId: string;
  registerName: string;
  closureDate: string;
  journalNo: number;
  theoreticalBalance: number;
  countedBalance: number;
  discrepancy: number;
  status: 'brouillon' | 'soumise' | 'validee';
  pvNo: string | null;
  createdBy: string | null;
  validatedBy: string | null;
  discrepancyType: 'excedent' | 'deficit' | null;
  procedureStatus: string | null;
  justification: string | null;
}

export interface ApiCashCount {
  denomination: number;
  quantity: number;
  amount: number;
}

export interface ApiCashTransfer {
  id: string;
  fromRegister: string;
  toRegister: string;
  amount: string;
  status: string;
  transportRef: string | null;
  createdAt: string;
}

export interface ClosureResult {
  id: string;
  theoreticalBalance: number;
  countedBalance: number;
  discrepancy: number;
  status: string;
  requiresSupervisor: boolean;
}

/** Coupures du franc CFA (billets puis pièces), de la plus grande à la plus petite. */
export const DENOMINATIONS = [10000, 5000, 2000, 1000, 500, 250, 200, 100, 50, 25, 10, 5] as const;

/** Total compté : somme coupure × quantité (quantités invalides ignorées). */
export function countTotal(counts: Record<number, number | string>): number {
  let total = 0;
  for (const [denom, qty] of Object.entries(counts)) {
    const q = Number(qty);
    if (Number.isInteger(q) && q > 0) total += Number(denom) * q;
  }
  return total;
}

/** Libellé de la procédure de contrôle selon le sens de l'écart. */
export function discrepancyLabel(discrepancy: number): string {
  if (Math.abs(discrepancy) < 0.005) return 'Aucun écart';
  return discrepancy > 0 ? 'Excédent de caisse' : 'Déficit de caisse';
}

export function formatFcfa(n: number): string {
  return `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
}

/** Procès-verbal de clôture, en texte brut (téléchargeable / imprimable). */
export function buildClosureMinutes(c: ApiCashClosure, counts: ApiCashCount[]): string {
  const lines = [
    `PROCÈS-VERBAL DE CLÔTURE DE CAISSE ${c.pvNo ?? '(non validé)'}`,
    `Caisse : ${c.registerName}`,
    `Date : ${c.closureDate}`,
    '',
    'Comptage par coupures :',
    ...counts.map(k => `  ${formatFcfa(k.denomination)} × ${k.quantity} = ${formatFcfa(k.amount)}`),
    '',
    `Solde théorique : ${formatFcfa(c.theoreticalBalance)}`,
    `Solde compté : ${formatFcfa(c.countedBalance)}`,
    `Écart : ${formatFcfa(c.discrepancy)} (${discrepancyLabel(c.discrepancy)})`,
  ];
  if (Math.abs(c.discrepancy) >= 0.005) {
    lines.push(
      `Procédure d'écart : ${c.procedureStatus ?? 'ouverte'}`,
      `Justification : ${c.justification ?? '—'}`
    );
  }
  lines.push(
    '',
    `Statut : ${c.status === 'validee' ? 'validée par un superviseur' : 'en attente de validation'}`
  );
  return lines.join('\n');
}

export async function fetchCashClosures(filter: {
  registerId?: string;
  from?: string;
  to?: string;
}): Promise<ApiCashClosure[]> {
  const qs = new URLSearchParams();
  if (filter.registerId) qs.set('registerId', filter.registerId);
  if (filter.from) qs.set('from', filter.from);
  if (filter.to) qs.set('to', filter.to);
  const q = qs.toString();
  const res = await apiFetch<{ closures: ApiCashClosure[] }>(
    `/api/v1/cash/closures${q ? `?${q}` : ''}`
  );
  return res.closures;
}

export async function fetchCashClosure(
  id: string
): Promise<ApiCashClosure & { counts: ApiCashCount[] }> {
  const res = await apiFetch<{ closure: ApiCashClosure & { counts: ApiCashCount[] } }>(
    `/api/v1/cash/closures/${id}`
  );
  return res.closure;
}

export async function submitCashClosureApi(
  registerId: string,
  counts: { denomination: number; quantity: number }[]
): Promise<ClosureResult> {
  const res = await apiFetch<{ closure: ClosureResult }>('/api/v1/cash/closures', {
    method: 'POST',
    body: JSON.stringify({ registerId, counts }),
  });
  return res.closure;
}

export async function validateCashClosureApi(
  id: string,
  input: { otpCode?: string; justification?: string }
): Promise<{ id: string; status: string; pvNo: string }> {
  const res = await apiFetch<{ closure: { id: string; status: string; pvNo: string } }>(
    `/api/v1/cash/closures/${id}/validate`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.closure;
}

/** Demande d'OTP à l'utilisateur connecté (purpose : operation_caisse | cloture_caisse). */
export async function requestCashOtpApi(purpose: 'operation_caisse' | 'cloture_caisse') {
  await apiFetch('/api/v1/auth/otp/request', {
    method: 'POST',
    body: JSON.stringify({ purpose }),
  });
}

export async function validateCashOperationApi(operationId: string, otpCode: string) {
  await apiFetch(`/api/v1/cash/operations/${operationId}/validate`, {
    method: 'POST',
    body: JSON.stringify({ otpCode }),
  });
}

export async function transferCashApi(input: {
  fromRegister: string;
  toRegister: string;
  amount: number;
  transportRef?: string;
}): Promise<void> {
  await apiFetch('/api/v1/cash/operations/transfer', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchCashTransfers(): Promise<ApiCashTransfer[]> {
  const res = await apiFetch<{ transfers: ApiCashTransfer[] }>('/api/v1/cash/transfers');
  return res.transfers;
}
