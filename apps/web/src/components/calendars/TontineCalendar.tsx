'use client';

// Calendrier des sessions de toutes les tontines (vue opérateur).
import { fetchTontineCalendar, type ApiTontineCalendarItem } from '../../lib/tontines';
import { Calendar, type CalendarEvent } from '../ui';

import { useMonthData } from './calendar-state';

const fmt = (v: string | number): string => `${Number(v).toLocaleString('fr-FR')} FCFA`;

export function toTontineEvents(items: ApiTontineCalendarItem[]): CalendarEvent[] {
  return items.map(s => {
    const levied = s.status === 'cloturee';
    // Pot : montant réellement versé pour une session levée, sinon pot attendu (cotisation × membres).
    const pot = levied && s.potAmount ? s.potAmount : String(Number(s.contribution) * s.members);
    return {
      id: s.sessionId,
      date: s.date,
      title: `${s.tontineName} · session ${s.sessionNo}`,
      detail: `${levied ? 'Levée' : 'Prévue'} · bénéficiaire : ${s.beneficiary ?? 'non désigné'}`,
      amount: `pot ${fmt(pot)}`,
      tone: levied ? 'success' : 'brand',
    };
  });
}

export function TontineCalendar({ live }: { live: boolean }) {
  const cal = useMonthData(live, fetchTontineCalendar);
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
        ariaLabel="Calendrier des sessions de tontine"
        year={cal.year}
        month={cal.month}
        onMonthChange={cal.setMonth}
        events={live ? toTontineEvents(cal.items) : []}
        loading={cal.loading}
        emptyMessage={
          live ? 'Aucune session ce mois-ci.' : 'Calendrier disponible connecté à l’API.'
        }
      />
    </div>
  );
}
