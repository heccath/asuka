import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ApplicationEvent, ScheduleLine, ScheduleTotals } from '../../lib/credits';

import { AmortizationTable } from './AmortizationTable';
import { ApplicationTimeline } from './ApplicationTimeline';

const ev = (over: Partial<ApplicationEvent>): ApplicationEvent => ({
  id: 'e',
  kind: 'soumise',
  fromStatus: null,
  toStatus: null,
  comment: null,
  payload: {},
  createdAt: '2026-08-12T10:00:00.000Z',
  actorId: null,
  actorName: null,
  ...over,
});

describe('ApplicationTimeline', () => {
  it('affiche les étapes datées, l’auteur et le motif d’une annulation', () => {
    render(
      <ApplicationTimeline
        events={[
          ev({ id: '1', kind: 'soumise', toStatus: 'soumise', actorName: 'Awa Agent' }),
          ev({
            id: '2',
            kind: 'annulee',
            fromStatus: 'soumise',
            toStatus: 'annulee',
            comment: 'Le client renonce',
          }),
        ]}
      />
    );
    expect(screen.getByText('Demande soumise')).toBeInTheDocument();
    expect(screen.getByText(/Awa Agent/)).toBeInTheDocument();
    expect(screen.getByText('Demande annulée')).toBeInTheDocument();
    expect(screen.getByText(/Le client renonce/)).toBeInTheDocument();
  });

  it('propose un état vide sans événement', () => {
    render(<ApplicationTimeline events={[]} />);
    expect(screen.getByText('Aucune étape enregistrée.')).toBeInTheDocument();
  });
});

describe('AmortizationTable', () => {
  const line = (n: number, status: string, overdue = false): ScheduleLine => ({
    id: `i${n}`,
    n,
    scheduleId: 's',
    scheduleType: 'initial',
    dueDate: '2026-09-15',
    principal: 100_000,
    interest: 5_000,
    fees: 0,
    total: 105_000,
    paidAmount: status === 'payee' ? 105_000 : 0,
    remaining: status === 'payee' ? 0 : 105_000,
    principalRemaining: status === 'payee' ? 0 : 100_000,
    status,
    overdue,
    paidAt: null,
    graceUntil: null,
  });
  const totals: ScheduleTotals = {
    principal: 200_000,
    interest: 10_000,
    fees: 0,
    total: 210_000,
    paid: 105_000,
    remaining: 105_000,
    outstandingPrincipal: 100_000,
    installments: 2,
    paidCount: 1,
    overdueCount: 1,
    suspendedCount: 0,
  };

  it('liste chaque échéance avec statut, retard et totaux', () => {
    render(
      <AmortizationTable schedule={[line(1, 'payee'), line(2, 'impayee', true)]} totals={totals} />
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Payée')).toBeInTheDocument();
    expect(screen.getByText('En retard')).toBeInTheDocument();
    expect(screen.getByText(/1\/2 payées/)).toBeInTheDocument();
  });
});
