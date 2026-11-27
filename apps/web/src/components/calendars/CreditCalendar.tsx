'use client';

// Calendrier des échéances de tous les contrats (vue opérateur).
import { fetchCreditCalendar, type ApiCreditCalendarItem } from '../../lib/credits';
import { Calendar, type CalendarEvent, type CalendarTone } from '../ui';

import { useMonthData } from './calendar-state';

const fmt = (v: string | number): string => `${Number(v).toLocaleString('fr-FR')} FCFA`;

const STATUS_LABEL: Record<string, string> = {
  a_venir: 'À venir',
  payee: 'Payée',
  partielle: 'Partiellement payée',
  impayee: 'Impayée',
  suspendue: 'Suspendue',
};

function toneOf(item: ApiCreditCalendarItem): CalendarTone {
  if (item.overdue || item.status === 'impayee') return 'danger';
  if (item.status === 'payee') return 'success';
  if (item.status === 'partielle') return 'warning';
  return 'neutral';
}

export function toCreditEvents(items: ApiCreditCalendarItem[]): CalendarEvent[] {
  return items.map(i => ({
    id: i.installmentId,
    date: i.dueDate,
    title: `${i.contractNo}${i.clientName ? ` · ${i.clientName}` : ''}`,
    detail: `${STATUS_LABEL[i.status] ?? i.status} · reste ${fmt(i.remaining)}${i.overdue ? ' · en retard' : ''}`,
    amount: fmt(i.total),
    tone: toneOf(i),
  }));
}

export function CreditCalendar({ live }: { live: boolean }) {
  const cal = useMonthData(live, fetchCreditCalendar);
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
        ariaLabel="Calendrier des échéances de crédit"
        year={cal.year}
        month={cal.month}
        onMonthChange={cal.setMonth}
        events={live ? toCreditEvents(cal.items) : []}
        loading={cal.loading}
        emptyMessage={
          live ? 'Aucune échéance ce mois-ci.' : 'Calendrier disponible connecté à l’API.'
        }
      />
    </div>
  );
}
