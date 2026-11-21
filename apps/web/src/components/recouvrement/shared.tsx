// Aides communes des écrans de recouvrement.
import { ApiError } from '../../lib/api';

export function formatFcfa(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return `${new Intl.NumberFormat('fr-FR').format(Math.round(n))} FCFA`;
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('fr-FR');
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium">
      {message}
    </p>
  );
}

export function InfoNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="status" className="bg-subtle text-ink rounded-xl px-3 py-2 text-sm">
      {message}
    </p>
  );
}

/** Ancienneté en tranches, utilisée par le filtre de la file. */
export const AGE_FILTERS = [
  { value: 'all', label: 'Toutes les anciennetés', min: undefined, max: undefined },
  { value: '1-7', label: 'J+1 à J+7', min: 1, max: 7 },
  { value: '8-30', label: 'J+8 à J+30', min: 8, max: 30 },
  { value: '31-90', label: 'J+31 à J+90', min: 31, max: 90 },
  { value: '91+', label: 'Plus de 90 jours', min: 91, max: undefined },
] as const;
