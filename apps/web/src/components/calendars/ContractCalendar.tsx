'use client';

// Calendrier de l'échéancier d'UN contrat, dans sa fiche. Les lignes viennent du
// détail déjà chargé. Le mois démarre sur la première échéance non soldée.
import { useState } from 'react';

import type { ScheduleLine } from '../../lib/credits';
import { Calendar, type CalendarEvent, type CalendarTone } from '../ui';

import { currentMonth } from './calendar-state';

const fcfa = (v: number): string => `${v.toLocaleString('fr-FR')} FCFA`;

const STATUS_LABEL: Record<string, string> = {
  a_venir: 'À venir',
  payee: 'Payée',
  partielle: 'Partiellement payée',
  impayee: 'Impayée',
  suspendue: 'Suspendue',
};

function toneOf(line: ScheduleLine): CalendarTone {
  if (line.overdue || line.status === 'impayee') return 'danger';
  if (line.status === 'payee') return 'success';
  if (line.status === 'partielle') return 'warning';
  return 'neutral';
}

export function ContractCalendar({ schedule }: { schedule: ScheduleLine[] }) {
  const firstOpen = schedule.find(l => l.status !== 'payee') ?? schedule[0];
  const [{ year, month }, setYM] = useState(() =>
    firstOpen
      ? {
          year: Number(firstOpen.dueDate.slice(0, 4)),
          month: Number(firstOpen.dueDate.slice(5, 7)) - 1,
        }
      : currentMonth()
  );

  const events: CalendarEvent[] = schedule.map(l => ({
    id: l.id,
    date: l.dueDate.slice(0, 10),
    title: `Échéance ${l.n}`,
    detail: `${STATUS_LABEL[l.status] ?? l.status} · reste ${fcfa(l.remaining)}${l.overdue ? ' · en retard' : ''}`,
    amount: fcfa(l.total),
    tone: toneOf(l),
  }));

  return (
    <Calendar
      ariaLabel="Calendrier des échéances du contrat"
      year={year}
      month={month}
      onMonthChange={(y, m) => setYM({ year: y, month: m })}
      events={events}
      emptyMessage="Aucune échéance pour ce contrat."
    />
  );
}
