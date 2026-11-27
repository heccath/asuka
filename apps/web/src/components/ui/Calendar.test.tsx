import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Calendar, type CalendarEvent } from './Calendar';

const EVENTS: CalendarEvent[] = [
  {
    id: '1',
    date: '2026-11-22',
    title: 'CT-001 · Awa',
    detail: 'Reste 500 FCFA',
    amount: '47 083 FCFA',
    tone: 'warning',
  },
  { id: '2', date: '2026-11-03', title: 'Session 1', tone: 'success' },
];

describe('Calendar', () => {
  it('affiche le mois et la liste des événements du mois, triée par date', () => {
    render(
      <Calendar
        ariaLabel="Test"
        year={2026}
        month={10}
        events={EVENTS}
        onMonthChange={() => {}}
        emptyMessage="vide"
      />
    );
    expect(screen.getByText('novembre 2026')).toBeInTheDocument();
    const agenda = screen.getByRole('heading', { name: 'Ce mois-ci' }).parentElement!;
    const items = agenda.querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Session 1');
    expect(items[1]).toHaveTextContent('CT-001 · Awa');
    expect(screen.getByText('47 083 FCFA')).toBeInTheDocument();
  });

  it('demande le mois précédent et le suivant au bon moment', () => {
    const onMonthChange = vi.fn();
    render(
      <Calendar
        ariaLabel="Test"
        year={2026}
        month={10}
        events={[]}
        onMonthChange={onMonthChange}
        emptyMessage="vide"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    expect(onMonthChange).toHaveBeenLastCalledWith(2026, 9);
    fireEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    expect(onMonthChange).toHaveBeenLastCalledWith(2026, 11);
  });

  it('change de année en passant décembre et janvier', () => {
    const onMonthChange = vi.fn();
    render(
      <Calendar
        ariaLabel="Test"
        year={2026}
        month={11}
        events={[]}
        onMonthChange={onMonthChange}
        emptyMessage="vide"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    expect(onMonthChange).toHaveBeenLastCalledWith(2027, 0);
  });

  it('affiche le message vide quand le mois n’a aucun événement', () => {
    render(
      <Calendar
        ariaLabel="Test"
        year={2026}
        month={10}
        events={[]}
        onMonthChange={() => {}}
        emptyMessage="Rien ce mois-ci."
      />
    );
    expect(screen.getByText('Rien ce mois-ci.')).toBeInTheDocument();
  });

  it('expose la grille comme tableau accessible', () => {
    render(
      <Calendar
        ariaLabel="Échéances test"
        year={2026}
        month={10}
        events={EVENTS}
        onMonthChange={() => {}}
        emptyMessage="vide"
      />
    );
    expect(screen.getByRole('table', { name: 'Échéances test' })).toBeInTheDocument();
  });
});
