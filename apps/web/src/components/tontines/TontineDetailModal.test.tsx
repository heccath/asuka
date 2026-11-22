import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as cash from '../../lib/cash';
import * as kyc from '../../lib/kyc';
import * as tontines from '../../lib/tontines';

import { paymentState, TontineDetailModal } from './TontineDetailModal';

vi.mock('../../lib/tontines', () => ({
  fetchTontineDetail: vi.fn(),
  addTontineMemberApi: vi.fn(),
  planTontineSessionsApi: vi.fn(),
  contributeTontineApi: vi.fn(),
  recordTontineDefaultApi: vi.fn(),
  levyTontineApi: vi.fn(),
  closeTontineCycleApi: vi.fn(),
}));
vi.mock('../../lib/cash', () => ({ fetchCashRegisters: vi.fn() }));
vi.mock('../../lib/kyc', () => ({ fetchClients: vi.fn() }));

const detail = {
  tontine: {
    id: 't1',
    name: 'Tontine du marché',
    type: 'rotative',
    periodicity: 'mensuelle',
    contribution: '10000',
    cycleLength: 2,
    management: 'imf',
    status: 'actif',
    penaltyAmount: '500',
    graceDays: 0,
    createdAt: '2026-01-01',
    members: 2,
    sessions: 2,
  },
  members: [
    {
      id: 'm1',
      clientId: 'c1',
      rotationOrder: 1,
      status: 'actif',
      lastName: 'Diallo',
      firstName: 'Awa',
      phone: '',
    },
    {
      id: 'm2',
      clientId: 'c2',
      rotationOrder: 2,
      status: 'actif',
      lastName: 'Sarr',
      firstName: 'Fatou',
      phone: '',
    },
  ],
  sessions: [
    {
      id: 's1',
      sessionNo: 1,
      date: '2099-01-01',
      status: 'planifiee',
      potAmount: null,
      winnerId: null,
    },
    {
      id: 's2',
      sessionNo: 2,
      date: '2099-02-01',
      status: 'planifiee',
      potAmount: null,
      winnerId: null,
    },
  ],
  contributions: [
    {
      id: 'k1',
      sessionId: 's1',
      memberId: 'm1',
      amount: '10000',
      penalty: '0',
      status: 'payee',
      late: false,
      paidAt: null,
      defaultReason: null,
    },
    {
      id: 'k2',
      sessionId: 's1',
      memberId: 'm2',
      amount: '10000',
      penalty: '0',
      status: 'defaut',
      late: false,
      paidAt: null,
      defaultReason: 'Absente',
    },
  ],
};

describe('paymentState', () => {
  it('distingue payé, retard, défaut et à payer', () => {
    expect(paymentState({ status: 'payee', late: false }, '2026-01-01', 0)).toBe('payee');
    expect(paymentState({ status: 'payee', late: true }, '2026-01-01', 0)).toBe('retard');
    expect(paymentState({ status: 'defaut', late: false }, '2026-01-01', 0)).toBe('defaut');
    expect(paymentState(undefined, '2026-01-01', 0, '2026-01-05')).toBe('retard');
    expect(paymentState(undefined, '2026-01-01', 7, '2026-01-05')).toBe('a_payer');
  });
});

/** Ouvre un onglet de la fiche (Aperçu, Membres, Sessions, Gérer). */
async function openTab(name: string): Promise<void> {
  await waitFor(() => expect(screen.getByRole('tab', { name })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('tab', { name }));
}

describe('TontineDetailModal', () => {
  beforeEach(() => {
    vi.mocked(tontines.fetchTontineDetail).mockResolvedValue(detail);
    vi.mocked(cash.fetchCashRegisters).mockResolvedValue([
      {
        id: 'r1',
        name: 'Caisse siège',
        type: 'principale',
        structureId: 's',
        status: 'ouverte',
        fundFloor: '0',
        cashCap: '0',
        opCap: '0',
      },
    ]);
    vi.mocked(kyc.fetchClients).mockResolvedValue([]);
  });

  it('affiche membres, états de cotisation et actions pour un agent habilité', async () => {
    render(
      <TontineDetailModal
        tontineId="t1"
        canCreate
        canExecute
        onClose={() => undefined}
        onChanged={() => undefined}
      />
    );
    await openTab('Membres');
    await waitFor(() => expect(screen.getByText('Membres (2/2)')).toBeInTheDocument());
    await openTab('Sessions');
    await waitFor(() => expect(screen.getByText('Payée')).toBeInTheDocument());
    expect(screen.getByText('Défaut')).toBeInTheDocument();
    expect(screen.getByText('Motif : Absente')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lever la session' })).toBeInTheDocument();
  });

  it('masque les actions sans permission', async () => {
    render(
      <TontineDetailModal
        tontineId="t1"
        canCreate={false}
        canExecute={false}
        onClose={() => undefined}
        onChanged={() => undefined}
      />
    );
    await openTab('Sessions');
    await waitFor(() => expect(screen.getByText('Payée')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Lever la session' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Encaisser' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ajouter' })).toBeNull();
  });
});
