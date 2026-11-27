'use client';

// Calendrier des sessions d'UNE tontine, dans sa fiche. Les données viennent du
// détail déjà chargé : pas de second appel. Le mois démarre sur la prochaine session.
import { useState } from 'react';

import { Calendar, type CalendarEvent } from '../ui';

import { currentMonth } from './calendar-state';

export interface TontineSessionForCalendar {
  id: string;
  sessionNo: number;
  date: string;
  status: string;
  potAmount: string | null;
}

const fcfa = (v: number): string => `${v.toLocaleString('fr-FR')} FCFA`;

export function TontineSessionsCalendar({
  sessions,
  beneficiaryOf,
  contribution,
  memberCount,
}: {
  sessions: TontineSessionForCalendar[];
  /** Nom du bénéficiaire prévu pour un numéro de session (rang de rotation). */
  beneficiaryOf: (sessionNo: number) => string | null;
  contribution: number;
  memberCount: number;
}) {
  const next = sessions.find(s => s.status !== 'cloturee') ?? sessions[0];
  const [{ year, month }, setYM] = useState(() =>
    next
      ? { year: Number(next.date.slice(0, 4)), month: Number(next.date.slice(5, 7)) - 1 }
      : currentMonth()
  );

  const events: CalendarEvent[] = sessions.map(s => {
    const levied = s.status === 'cloturee';
    const pot = levied && s.potAmount ? Number(s.potAmount) : contribution * memberCount;
    return {
      id: s.id,
      date: s.date.slice(0, 10),
      title: `Session ${s.sessionNo}`,
      detail: `${levied ? 'Levée' : 'Prévue'} · bénéficiaire : ${beneficiaryOf(s.sessionNo) ?? 'non désigné'}`,
      amount: `pot ${fcfa(pot)}`,
      tone: levied ? 'success' : 'brand',
    };
  });

  return (
    <Calendar
      ariaLabel="Calendrier des sessions de cette tontine"
      year={year}
      month={month}
      onMonthChange={(y, m) => setYM({ year: y, month: m })}
      events={events}
      emptyMessage="Aucune session planifiée. Le calendrier se définit dans l’onglet Gérer."
    />
  );
}
