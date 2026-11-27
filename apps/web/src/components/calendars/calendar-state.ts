// Mois affiché par un calendrier + période à charger. Partagé par les trois calendriers.
import { useEffect, useState } from 'react';

import { monthBounds } from '../../lib/calendar';

/** Mois courant (UTC), 0-11. */
export function currentMonth(): { year: number; month: number } {
  const now = new Date();
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() };
}

interface MonthResult<T> {
  /** Mois auquel appartient ce résultat (« AAAA-M »). */
  key: string;
  items: T[];
  error: string | null;
}

/**
 * Charge les éléments du mois affiché. `load` n'est appelé qu'en mode connecté
 * (`enabled`). Chaque résultat est rattaché à son mois : un résultat périmé n'est
 * jamais affiché, et le chargement se déduit de la comparaison (pas de setState
 * synchrone dans l'effet).
 */
export function useMonthData<T>(
  enabled: boolean,
  load: (from: string, to: string) => Promise<T[]>
): {
  year: number;
  month: number;
  setMonth: (year: number, month: number) => void;
  items: T[];
  loading: boolean;
  error: string | null;
} {
  const [{ year, month }, setYM] = useState(currentMonth);
  const key = `${year}-${month}`;
  const [result, setResult] = useState<MonthResult<T>>({ key: '', items: [], error: null });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const monthKey = `${year}-${month}`;
    const { from, to } = monthBounds(year, month);
    load(from, to)
      .then(rows => {
        if (!cancelled) setResult({ key: monthKey, items: rows, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setResult({
            key: monthKey,
            items: [],
            error: err instanceof Error ? err.message : 'Calendrier indisponible.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, year, month, load]);

  const current = result.key === key;
  return {
    year,
    month,
    setMonth: (y, m) => setYM({ year: y, month: m }),
    items: current ? result.items : [],
    loading: enabled && !current,
    error: current ? result.error : null,
  };
}
