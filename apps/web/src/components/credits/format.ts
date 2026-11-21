// Libellés et formats partagés des écrans de crédit.
import type { BadgeTone } from '../ui';

export const fmt = (n: number): string => n.toLocaleString('fr-FR') + ' FCFA';

export function fmtDate(d: string | null | undefined): string {
  if (!d) return '—';
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('fr-FR');
}

export function fmtDateTime(d: string | null | undefined): string {
  if (!d) return '—';
  const date = new Date(d);
  return Number.isNaN(date.getTime())
    ? '—'
    : `${date.toLocaleDateString('fr-FR')} ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
}

export const STATUS_LABEL: Record<string, string> = {
  brouillon: 'Brouillon',
  soumise: 'Soumise',
  en_evaluation: 'En évaluation',
  en_comite: 'En comité',
  approuvee: 'Approuvée',
  refusee: 'Refusée',
  complements: 'Compléments demandés',
  annulee: 'Annulée',
};

export const STATUS_TONE: Record<string, BadgeTone> = {
  brouillon: 'neutral',
  soumise: 'info',
  en_evaluation: 'warning',
  en_comite: 'warning',
  approuvee: 'success',
  refusee: 'danger',
  complements: 'warning',
  annulee: 'neutral',
};

export const EVENT_LABEL: Record<string, string> = {
  brouillon: 'Brouillon enregistré',
  modifiee: 'Brouillon modifié',
  soumise: 'Demande soumise',
  evaluee: 'Dossier évalué',
  vote: 'Vote du comité',
  garantie: 'Garantie déclarée',
  decision: 'Décision',
  complements_fournis: 'Compléments fournis',
  annulee: 'Demande annulée',
  octroyee: 'Crédit octroyé',
  decaissee: 'Crédit décaissé',
};

export const DECISION_LABEL: Record<string, string> = {
  approuvee: 'Approuvée',
  refusee: 'Refusée',
  complements: 'Compléments demandés',
};

export const GUARANTEE_LABEL: Record<string, string> = {
  caution: 'Caution',
  nantissement: 'Nantissement',
  hypotheque: 'Hypothèque',
  epargne_garantie: 'Épargne de garantie',
};

export const CHANNEL_LABEL: Record<string, string> = {
  guichet: 'Guichet',
  mobile_money: 'Mobile money',
  carte: 'Carte',
  virement: 'Virement',
  hors_ligne: 'Hors ligne',
};

export const INSTALLMENT_LABEL: Record<string, string> = {
  a_venir: 'À venir',
  payee: 'Payée',
  partielle: 'Partielle',
  impayee: 'Impayée',
  suspendue: 'Suspendue',
};

export const CONTRACT_LABEL: Record<string, string> = {
  actif: 'Actif',
  solde: 'Soldé',
  impaye: 'Impayé',
  contentieux: 'Contentieux',
  radie: 'Radié',
  cloture: 'Clôturé',
};

/** Détail lisible d'un événement de la frise (décision, vote, montants…). */
export function describeEvent(kind: string, payload: Record<string, unknown>): string | null {
  switch (kind) {
    case 'decision':
      return DECISION_LABEL[String(payload.decision)] ?? null;
    case 'vote':
      return payload.vote ? `Vote : ${String(payload.vote)}` : null;
    case 'evaluee':
      return `Avis ${String(payload.recommendation ?? 'reserve')} — revenu net disponible ${fmt(Number(payload.rnd ?? 0))}`;
    case 'garantie':
      return `${GUARANTEE_LABEL[String(payload.type)] ?? String(payload.type)} — ${fmt(Number(payload.valuation ?? 0))}`;
    case 'octroyee':
      return payload.contractNo ? `Contrat ${String(payload.contractNo)}` : null;
    case 'decaissee':
      return `${fmt(Number(payload.netAmount ?? 0))} versés (${CHANNEL_LABEL[String(payload.channel)] ?? String(payload.channel)})`;
    case 'complements_fournis': {
      const n = Array.isArray(payload.pieces) ? payload.pieces.length : 0;
      return n > 0 ? `${n} pièce(s) jointe(s)` : null;
    }
    default:
      return null;
  }
}
