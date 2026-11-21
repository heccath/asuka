import { ApiError } from '../../lib/api';

export { Alert } from '../caisse/Alert';

export function fmt(n: number): string {
  return `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} FCFA`;
}

export function errMsg(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export function shortDate(d: string): string {
  return new Date(d).toLocaleDateString('fr-FR', { timeZone: 'UTC' });
}

/** Colonne de tête lisible lors du défilement horizontal des tableaux comptables. */
export const STICKY_FIRST = 'sticky left-0 z-[1] bg-surface';

export const STATUS_LABEL: Record<string, string> = {
  brouillon: 'Brouillon',
  validee: 'Validée',
  contre_passee: 'Contre-passée',
  ouverte: 'Ouverte',
  cloturee: 'Clôturée',
  rouverte: 'Rouverte',
  verrouillee: 'Verrouillée',
  importe: 'Importé',
  en_rapprochement: 'En rapprochement',
  valide: 'Validé',
  lettre: 'Lettré',
  ecart: 'Écart',
  justifie: 'Justifié',
  en_service: 'En service',
  cede: 'Cédée',
  calculee: 'Calculée',
  ajustee: 'Ajustée',
};

export const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

export function downloadText(name: string, text: string, mime = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
