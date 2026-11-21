'use client';

import { countTotal, DENOMINATIONS, formatFcfa } from '../../lib/cash';

export interface CashCountFormProps {
  counts: Record<number, string>;
  onChange: (counts: Record<number, string>) => void;
  disabled?: boolean;
}

/** Comptage physique par coupure — total recalculé à chaque saisie.
 *  Le solde théorique n'est volontairement pas affiché : comptage à l'aveugle. */
export function CashCountForm({ counts, onChange, disabled = false }: CashCountFormProps) {
  const total = countTotal(counts);
  return (
    <div className="space-y-3">
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {DENOMINATIONS.map(d => {
          const qty = Number(counts[d] ?? 0);
          const id = `coupure-${d}`;
          return (
            <li
              key={d}
              className="border-hairline bg-surface flex items-center gap-3 rounded-xl border px-3 py-2"
            >
              <label htmlFor={id} className="text-ink tabular w-24 shrink-0 text-sm font-medium">
                {d.toLocaleString('fr-FR')}
              </label>
              <input
                id={id}
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                disabled={disabled}
                value={counts[d] ?? ''}
                placeholder="0"
                aria-label={`Quantité de coupures de ${d} FCFA`}
                onChange={e => onChange({ ...counts, [d]: e.target.value })}
                className="border-hairline bg-surface text-ink focus:ring-accent tabular h-9 w-20 rounded-lg border px-2 text-right text-sm focus:ring-2 focus:outline-none"
              />
              <span className="text-muted tabular ml-auto text-xs">
                {Number.isInteger(qty) && qty > 0 ? formatFcfa(d * qty) : '—'}
              </span>
            </li>
          );
        })}
      </ul>
      <p
        className="bg-elevated flex items-center justify-between rounded-xl px-4 py-3 text-sm"
        aria-live="polite"
      >
        <span className="text-muted">Total compté</span>
        <span className="text-ink tabular text-lg font-semibold">{formatFcfa(total)}</span>
      </p>
    </div>
  );
}
