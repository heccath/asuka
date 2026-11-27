'use client';

// Calendrier mensuel réutilisable (crédit, tontine, épargne). La grille montre les
// événements jour par jour ; la liste « du mois » en dessous les donne en clair,
// utilisable sur téléphone où la grille devient étroite.
import { useMemo } from 'react';

import {
  WEEKDAYS,
  groupByDay,
  isoDay,
  monthGrid,
  monthTitle,
  shiftMonth,
} from '../../lib/calendar';

export type CalendarTone = 'success' | 'warning' | 'danger' | 'brand' | 'neutral';

export interface CalendarEvent {
  id: string;
  /** « AAAA-MM-JJ » */
  date: string;
  title: string;
  /** Ligne secondaire (client, bénéficiaire, reste à payer…). */
  detail?: string;
  /** Montant affiché tel quel (déjà formaté). */
  amount?: string;
  tone: CalendarTone;
}

export interface CalendarProps {
  year: number;
  /** 0-11 */
  month: number;
  events: CalendarEvent[];
  onMonthChange: (year: number, month: number) => void;
  ariaLabel: string;
  emptyMessage: string;
  loading?: boolean;
}

const CHIP: Record<CalendarTone, string> = {
  success: 'bg-success-bg text-success',
  warning: 'bg-warning-bg text-warning',
  danger: 'bg-danger-bg text-danger',
  brand: 'bg-info-bg text-info',
  neutral: 'bg-subtle text-muted',
};

const DOT: Record<CalendarTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  brand: 'bg-info',
  neutral: 'bg-faint',
};

const MAX_CHIPS = 2;

export function Calendar({
  year,
  month,
  events,
  onMonthChange,
  ariaLabel,
  emptyMessage,
  loading = false,
}: CalendarProps) {
  const weeks = useMemo(() => monthGrid(year, month), [year, month]);
  const byDay = useMemo(() => groupByDay(events, e => e.date), [events]);
  const today = isoDay(new Date());
  const monthEvents = useMemo(
    () =>
      events
        .filter(e => e.date.slice(0, 7) === `${year}-${String(month + 1).padStart(2, '0')}`)
        .sort((a, b) =>
          a.date === b.date ? a.title.localeCompare(b.title) : a.date.localeCompare(b.date)
        ),
    [events, year, month]
  );

  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);

  return (
    <section aria-label={ariaLabel} className="space-y-4" aria-busy={loading || undefined}>
      <header className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onMonthChange(prev.year, prev.month)}
          aria-label="Mois précédent"
          className="border-border text-ink hover:bg-subtle grid size-9 place-items-center rounded-lg border transition-colors"
        >
          <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
            <path d="M12.7 15.3a1 1 0 0 1-1.4 0l-4.6-4.6a1 1 0 0 1 0-1.4l4.6-4.6a1 1 0 1 1 1.4 1.4L9.4 10l3.3 3.3a1 1 0 0 1 0 1.4Z" />
          </svg>
        </button>
        <p className="font-display text-ink text-base font-semibold capitalize" aria-live="polite">
          {monthTitle(year, month)}
        </p>
        <button
          type="button"
          onClick={() => onMonthChange(next.year, next.month)}
          aria-label="Mois suivant"
          className="border-border text-ink hover:bg-subtle grid size-9 place-items-center rounded-lg border transition-colors"
        >
          <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
            <path d="M7.3 4.7a1 1 0 0 1 1.4 0l4.6 4.6a1 1 0 0 1 0 1.4l-4.6 4.6a1 1 0 0 1-1.4-1.4L10.6 10 7.3 6.7a1 1 0 0 1 0-1.4Z" />
          </svg>
        </button>
      </header>

      <div className="border-hairline overflow-hidden rounded-xl border">
        <table className="w-full table-fixed border-collapse text-left">
          <caption className="sr-only">{ariaLabel}</caption>
          <thead className="bg-subtle">
            <tr>
              {WEEKDAYS.map(w => (
                <th
                  key={w}
                  scope="col"
                  className="text-muted px-1 py-2 text-center text-xs font-medium"
                >
                  {w}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map(week => (
              <tr key={week[0].date} className="divide-hairline divide-x">
                {week.map(cell => {
                  const dayEvents = byDay.get(cell.date) ?? [];
                  const shown = dayEvents.slice(0, MAX_CHIPS);
                  const overflow = dayEvents.length - shown.length;
                  return (
                    <td
                      key={cell.date}
                      className={`border-hairline h-24 min-w-0 border-t p-1 align-top sm:h-28 sm:p-1.5 ${
                        cell.inMonth ? '' : 'bg-subtle/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`tabular text-xs font-medium ${
                            cell.date === today
                              ? 'bg-accent-solid text-on-accent grid size-6 place-items-center rounded-full'
                              : cell.inMonth
                                ? 'text-ink'
                                : 'text-faint'
                          }`}
                        >
                          {cell.day}
                        </span>
                        {dayEvents.length > 0 ? (
                          <span className="sm:hidden">
                            <span
                              className={`inline-block size-1.5 rounded-full ${DOT[dayEvents[0].tone]}`}
                              aria-hidden
                            />
                          </span>
                        ) : null}
                      </div>
                      <ul className="mt-1 hidden space-y-0.5 sm:block">
                        {shown.map(e => (
                          <li
                            key={e.id}
                            title={`${e.title}${e.detail ? ` — ${e.detail}` : ''}`}
                            className={`truncate rounded px-1 py-0.5 text-[11px] leading-tight ${CHIP[e.tone]}`}
                          >
                            {e.title}
                          </li>
                        ))}
                        {overflow > 0 ? (
                          <li className="text-muted px-1 text-[11px]">+{overflow} autre(s)</li>
                        ) : null}
                      </ul>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section aria-labelledby="calendar-agenda" className="space-y-2">
        <h3 id="calendar-agenda" className="text-ink text-sm font-semibold">
          Ce mois-ci
        </h3>
        {monthEvents.length === 0 ? (
          <p className="text-muted text-sm">{loading ? 'Chargement…' : emptyMessage}</p>
        ) : (
          <ul className="divide-hairline border-hairline divide-y rounded-xl border">
            {monthEvents.map(e => (
              <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`size-2 shrink-0 rounded-full ${DOT[e.tone]}`} aria-hidden />
                  <div className="min-w-0">
                    <p className="text-ink truncate text-sm font-medium">
                      <span className="tabular text-muted mr-2 text-xs">
                        {e.date.slice(8, 10)}/{e.date.slice(5, 7)}
                      </span>
                      {e.title}
                    </p>
                    {e.detail ? <p className="text-muted truncate text-xs">{e.detail}</p> : null}
                  </div>
                </div>
                {e.amount ? (
                  <span className="tabular text-ink shrink-0 text-sm font-medium">{e.amount}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
