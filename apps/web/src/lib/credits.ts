// Client crédits (back-office) — /api/v1/credits/* (credits.controller.ts).
// Gates serveur : credits.lire (liste, détails), credits.creer (saisie, brouillon,
// soumission, annulation, compléments), credits.evaluer, credits.decider (vote,
// décision), credits.octroyer (garanties, octroi, décaissement).
// Le mode démo ne passe pas par ce client (état local côté page).
import { apiFetch } from './api';

// ---------------------------------------------------------------------------
// Demandes
// ---------------------------------------------------------------------------
export interface ApiApplication {
  id: string;
  status: string;
  amount: string | number;
  duration: number;
  submittedAt: string | null;
  createdAt: string;
  clientId?: string;
  productId?: string;
  groupId?: string | null;
  groupName?: string | null;
  clientName: string | null;
  productName: string | null;
}

export async function fetchApplications(status?: string): Promise<ApiApplication[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await apiFetch<{ applications: ApiApplication[] }>(
    `/api/v1/credits/applications${qs}`
  );
  return res.applications;
}

export interface SubmitApplicationInput {
  clientId: string;
  productId: string;
  amount: number;
  duration: number;
  /** Obligatoire pour un produit de crédit de groupe. */
  groupId?: string;
  /** Enregistre un brouillon (soumission ultérieure). */
  draft?: boolean;
}

/** Dépose une demande (credits.creer) — POST /api/v1/credits/applications.
 *  Sans `draft`, le serveur vérifie l'éligibilité (KYC validé + pièce valide). */
export async function submitApplicationApi(input: SubmitApplicationInput): Promise<string> {
  const res = await apiFetch<{ application: { id: string; status: string } }>(
    '/api/v1/credits/applications',
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.application.id;
}

export interface ApplicationEvent {
  id: string;
  kind: string;
  fromStatus: string | null;
  toStatus: string | null;
  comment: string | null;
  payload: Record<string, unknown>;
  createdAt: string | null;
  actorId: string | null;
  actorName: string | null;
}

export interface ApplicationEvaluation {
  id: string;
  version: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  rnd: number;
  debtRatio: number;
  capacity: number;
  fiveC: Record<string, unknown>;
  recommendation: string;
  justification: string | null;
  createdAt: string | null;
  evaluatorName: string | null;
}

export interface ApplicationVote {
  id: string;
  voterId: string;
  voterName: string | null;
  vote: 'pour' | 'contre' | 'abstention';
  comment: string | null;
  votedAt: string | null;
}

export interface ApplicationDecision {
  id: string;
  decision: string;
  decidedAt: string | null;
  decidedBy: string;
  decidedByName: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
}

export interface ApplicationGuarantee {
  id: string;
  source: 'demande' | 'contrat';
  type: string;
  description: string | null;
  valuation: number;
  status: string;
}

export interface ApplicationDisbursement {
  id: string;
  channel: string;
  status: string;
  grossAmount: number;
  feesTotal: number;
  insurancePremium: number;
  netAmount: number;
  receiptNo: string | null;
  createdAt: string | null;
}

export interface ApplicationAvailable {
  edit: boolean;
  submit: boolean;
  cancel: boolean;
  evaluate: boolean;
  vote: boolean;
  decide: boolean;
  respondComplements: boolean;
  addGuarantee: boolean;
  grant: boolean;
  disburse: boolean;
}

export interface ApplicationDetail {
  application: {
    id: string;
    status: string;
    amount: number;
    duration: number;
    submittedAt: string | null;
    createdAt: string | null;
    consentVersion: string | null;
    consentAt: string | null;
    cancelledReason: string | null;
    cancelledAt: string | null;
    client: {
      id: string;
      name: string | null;
      phone: string | null;
      kycStatus: string;
      structureId: string | null;
    };
    product: {
      id: string;
      name: string;
      code: string;
      type: string;
      guaranteeRequired: boolean;
    };
    group: { id: string; name: string } | null;
  };
  events: ApplicationEvent[];
  evaluations: ApplicationEvaluation[];
  votes: {
    tally: { pour: number; contre: number; abstention: number };
    items: ApplicationVote[];
  };
  decisions: ApplicationDecision[];
  guarantees: ApplicationGuarantee[];
  contract: {
    id: string;
    contractNo: string;
    status: string;
    amount: number;
    issuedAt: string | null;
    maturityDate: string | null;
    disbursements: ApplicationDisbursement[];
  } | null;
  available: ApplicationAvailable;
}

/** Détail d'une demande : frise, évaluation, votes, décision, garanties (credits.lire). */
export async function fetchApplicationDetail(id: string): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/api/v1/credits/applications/${id}`);
}

/** Modifie un brouillon (credits.creer). `groupId: null` retire le groupe. */
export async function updateDraftApi(
  id: string,
  patch: { productId?: string; amount?: number; duration?: number; groupId?: string | null }
): Promise<void> {
  await apiFetch(`/api/v1/credits/applications/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

/** Soumet un brouillon (brouillon → soumise) — contrôle KYC côté serveur. */
export async function submitDraftApi(id: string): Promise<void> {
  await apiFetch(`/api/v1/credits/applications/${id}/submit`, { method: 'POST', body: '{}' });
}

/** Annule une demande non décidée — motif obligatoire. */
export async function cancelApplicationApi(id: string, reason: string): Promise<void> {
  await apiFetch(`/api/v1/credits/applications/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

/** Répond à une demande de compléments (complements → en_evaluation). */
export async function respondComplementsApi(
  id: string,
  input: { comment?: string; pieces?: { name: string; ref?: string }[] }
): Promise<void> {
  await apiFetch(`/api/v1/credits/applications/${id}/complements`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface EvaluationInput {
  monthlyIncome: number;
  monthlyExpenses: number;
  recommendation: 'favorable' | 'reserve' | 'defavorable';
  justification?: string;
  fiveC?: Record<string, unknown>;
}

export interface EvaluationResult {
  rnd: number;
  debtRatio: number;
  capacity: number;
  recommended: boolean;
  recommendation: string;
  indicative: boolean;
}

/** Évalue le dossier (credits.evaluer) — RND, capacité, avis indicatif. */
export async function evaluateApplicationApi(
  id: string,
  input: EvaluationInput
): Promise<EvaluationResult> {
  const res = await apiFetch<{ evaluation: EvaluationResult }>(
    `/api/v1/credits/applications/${id}/evaluate`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.evaluation;
}

/** Vote de comité (credits.decider) — un vote par membre. */
export async function voteApplicationApi(
  id: string,
  vote: 'pour' | 'contre' | 'abstention',
  comment?: string
): Promise<void> {
  await apiFetch(`/api/v1/credits/applications/${id}/vote`, {
    method: 'POST',
    body: JSON.stringify({ vote, comment }),
  });
}

export interface DecideInput {
  decision: 'approuvee' | 'refusee' | 'complements';
  /** Seconde personne de la double validation (distincte de l'utilisateur courant). */
  approvedBy: string;
  /** Code OTP (objet `decision_credit`) de la seconde personne. */
  otpCode: string;
  comment?: string;
}

/** Décision finale — double validation + OTP (credits.decider). */
export async function decideApplicationApi(id: string, input: DecideInput): Promise<string> {
  const res = await apiFetch<{ application: { status: string } }>(
    `/api/v1/credits/applications/${id}/decide`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.application.status;
}

export type GuaranteeType = 'caution' | 'nantissement' | 'hypotheque' | 'epargne_garantie';

/** Déclare une garantie, au stade de la demande (applicationId) ou d'un contrat. */
export async function registerGuaranteeApi(input: {
  applicationId?: string;
  contractId?: string;
  type: GuaranteeType;
  description?: string;
  valuation: number;
}): Promise<void> {
  await apiFetch('/api/v1/credits/guarantees', { method: 'POST', body: JSON.stringify(input) });
}

/** Octroi : crée le contrat et son échéancier (credits.octroyer). */
export async function grantApplicationApi(
  id: string,
  input: { structureId?: string; contractNo?: string } = {}
): Promise<{ contractId: string; scheduleId: string }> {
  const res = await apiFetch<{ contract: { contractId: string; scheduleId: string } }>(
    `/api/v1/credits/applications/${id}/grant`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.contract;
}

/** Décaisse un contrat (credits.octroyer) — OTP `decaissement` de l'utilisateur courant. */
export async function disburseContractApi(
  contractId: string,
  input: { channel: 'guichet' | 'mobile_money'; otpCode: string; registerId?: string }
): Promise<{ id: string; status: string }> {
  const res = await apiFetch<{ disbursement: { id: string; status: string } }>(
    `/api/v1/credits/${contractId}/disburse`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.disbursement;
}

/** Envoie un code OTP à l'utilisateur courant (objet : decaissement, operation_caisse…). */
export async function requestOtpApi(purpose: string): Promise<void> {
  await apiFetch('/api/v1/auth/otp/request', { method: 'POST', body: JSON.stringify({ purpose }) });
}

// ---------------------------------------------------------------------------
// Contrats
// ---------------------------------------------------------------------------
export interface ApiContract {
  id: string;
  contractNo: string;
  clientName: string | null;
  amount: number;
  interestRate: number | null;
  status: string;
  issuedAt: string | null;
  nextDueDate: string | null;
  nextAmount: number | null;
  remaining: number;
}

export interface ApiContractsSummary {
  active: number;
  outstanding: number;
  avgRate: number | null;
  late: number;
}

/** Contrats + agrégats portefeuille (SC-BO-10/13) — credits.lire. */
export async function fetchContracts(): Promise<{
  contracts: ApiContract[];
  summary: ApiContractsSummary;
}> {
  return apiFetch<{ contracts: ApiContract[]; summary: ApiContractsSummary }>(
    '/api/v1/credits/contracts'
  );
}

export interface ScheduleLine {
  id: string;
  n: number;
  scheduleId: string;
  scheduleType: string;
  dueDate: string;
  principal: number;
  interest: number;
  fees: number;
  total: number;
  paidAmount: number;
  remaining: number;
  principalRemaining: number;
  status: string;
  overdue: boolean;
  paidAt: string | null;
  graceUntil: string | null;
}

export interface ScheduleTotals {
  principal: number;
  interest: number;
  fees: number;
  total: number;
  paid: number;
  remaining: number;
  outstandingPrincipal: number;
  installments: number;
  paidCount: number;
  overdueCount: number;
  suspendedCount: number;
}

export interface ContractGuarantee {
  id: string;
  type: string;
  description: string | null;
  valuation: number;
  status: string;
  createdAt: string | null;
}

export interface ContractDetail {
  contract: {
    id: string;
    contractNo: string;
    status: string;
    amount: number;
    currency: string;
    interestRate: number | null;
    issuedAt: string | null;
    maturityDate: string | null;
    applicationId: string | null;
    structureId: string;
    clientId: string;
    clientName: string | null;
    productName: string;
    productCode: string;
  };
  schedule: ScheduleLine[];
  totals: ScheduleTotals;
  disbursements: ApplicationDisbursement[];
  repayments: {
    id: string;
    amount: number;
    channel: string;
    lateInterest: number;
    receiptRef: string | null;
    createdAt: string | null;
  }[];
  guarantees: ContractGuarantee[];
  reschedulings: {
    id: string;
    downPayment: number;
    counter: number;
    status: string;
    createdAt: string | null;
  }[];
}

/** Détail d'un contrat + tableau d'amortissement complet (credits.lire). */
export async function fetchContractDetail(id: string): Promise<ContractDetail> {
  return apiFetch<ContractDetail>(`/api/v1/credits/contracts/${id}`);
}

export async function fetchContractGuarantees(id: string): Promise<ContractGuarantee[]> {
  const res = await apiFetch<{ guarantees: ContractGuarantee[] }>(
    `/api/v1/credits/contracts/${id}/guarantees`
  );
  return res.guarantees;
}

// ---------------------------------------------------------------------------
// Simulation (route publique, aucune demande créée)
// ---------------------------------------------------------------------------
export interface CreditSimulation {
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
  schedule: { n: number; dueDate: string; principal: number; interest: number; total: number }[];
  teg: number;
  indicative: boolean;
}

export async function simulateCreditApi(input: {
  productId: string;
  amount: number;
  duration: number;
}): Promise<CreditSimulation> {
  const res = await apiFetch<{ simulation: CreditSimulation }>('/api/v1/credits/simulate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.simulation;
}

/** Une échéance de contrat, vue calendrier (API /credits/calendar). */
export interface ApiCreditCalendarItem {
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

/** Échéances de tous les contrats entre deux dates (AAAA-MM-JJ, bornes incluses). */
export async function fetchCreditCalendar(
  from: string,
  to: string
): Promise<ApiCreditCalendarItem[]> {
  const res = await apiFetch<{ installments: ApiCreditCalendarItem[] }>(
    `/api/v1/credits/calendar?from=${from}&to=${to}`
  );
  return res.installments;
}
