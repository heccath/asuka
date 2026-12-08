// Règle d'imputation d'un remboursement (DEC-A13, docs/decisions-phase1.md) :
// un paiement, total ou partiel, couvre d'abord les intérêts dus sur
// l'échéance, puis les frais, et seulement le reste réduit le capital.
// Jamais de répartition proportionnelle (prorata) entre les trois — une
// répartition prorata fait apparaître un remboursement comme ayant réduit le
// capital alors que les intérêts dus restent impayés, ce qui fausse à la fois
// la comptabilité (postRepaymentEntry) et le capital restant dû affiché au
// client et en back-office (quoteEarlyRepayment, app_client_portfolio).
//
// Pour un paiement qui couvre l'échéance en entier (paidAmount === total),
// le résultat est strictement identique à l'ancienne répartition prorata :
// seul le cas d'un paiement partiel change de comportement.

export interface InstallmentDue {
  interest: number;
  fees: number;
  principal: number;
}

export interface AllocationResult {
  interestPaid: number;
  feesPaid: number;
  principalPaid: number;
}

function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

/** Répartit `paidAmount` sur une échéance : intérêts d'abord, puis frais, puis capital. */
export function allocateInterestFirst(paidAmount: number, due: InstallmentDue): AllocationResult {
  let left = Number.isFinite(paidAmount) ? Math.max(0, paidAmount) : 0;
  const interestPaid = roundMoney(Math.min(left, Math.max(0, due.interest)));
  left = roundMoney(left - interestPaid);
  const feesPaid = roundMoney(Math.min(left, Math.max(0, due.fees)));
  left = roundMoney(left - feesPaid);
  const principalPaid = roundMoney(Math.min(left, Math.max(0, due.principal)));
  return { interestPaid, feesPaid, principalPaid };
}
