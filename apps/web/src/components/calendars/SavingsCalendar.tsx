'use client';

// Calendrier des mouvements d'épargne : dépôts, retraits, intérêts crédités, transferts.
import { fetchSavingsCalendar, type ApiSavingsCalendarItem } from '../../lib/savings';
import { Calendar, type CalendarEvent, type CalendarTone } from '../ui';

import { useMonthData } from './calendar-state';

const fmt = (v: string | number): string => `${Number(v).toLocaleString('fr-FR')} FCFA`;

const TYPE: Record<string, { label: string; tone: CalendarTone; sign: string }> = {
  depot: { label: 'Dépôt', tone: 'success', sign: '+' },
  retrait: { label: 'Retrait', tone: 'warning', sign: '−' },
  interets_crediteurs: { label: 'Intérêts crédités', tone: 'brand', sign: '+' },
  transfert: { label: 'Transfert', tone: 'neutral', sign: '' },
};

export function toSavingsEvents(items: ApiSavingsCalendarItem[]): CalendarEvent[] {
  return items.map(m => {
    const t = TYPE[m.type] ?? { label: m.type, tone: 'neutral' as const, sign: '' };
    return {
      id: m.transactionId,
      date: m.date,
      title: `${t.label} · ${m.accountNo}`,
      detail: [m.clientName, m.productName].filter(Boolean).join(' · ') || undefined,
      amount: `${t.sign}${fmt(m.amount)}`,
      tone: t.tone,
    };
  });
}

export function SavingsCalendar({ live }: { live: boolean }) {
  const cal = useMonthData(live, fetchSavingsCalendar);
  return (
    <div className="space-y-3">
      {cal.error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-lg px-3 py-2 text-sm font-medium"
        >
          {cal.error}
        </p>
      ) : null}
      <Calendar
        ariaLabel="Calendrier des mouvements d'épargne"
        year={cal.year}
        month={cal.month}
        onMonthChange={cal.setMonth}
        events={live ? toSavingsEvents(cal.items) : []}
        loading={cal.loading}
        emptyMessage={
          live ? 'Aucun mouvement ce mois-ci.' : 'Calendrier disponible connecté à l’API.'
        }
      />
    </div>
  );
}
