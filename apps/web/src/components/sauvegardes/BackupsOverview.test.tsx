import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as api from '../../lib/backups';

import { BackupsOverview, fmtMinutes } from './BackupsOverview';

vi.mock('../../lib/backups', () => ({
  fetchBackupStatus: vi.fn(),
  fetchRestoreExercises: vi.fn(),
}));

const status = {
  configured: true,
  asOf: '2026-11-21T12:00:00Z',
  lastBackup: {
    name: '20261121_020000',
    at: '2026-11-21T02:00:00Z',
    monthly: false,
    sizeBytes: 5_000_000,
  },
  backups: [
    { name: '20261121_020000', at: '2026-11-21T02:00:00Z', monthly: false, sizeBytes: 5_000_000 },
  ],
  wal: { count: 12, lastAt: '2026-11-21T11:55:00Z' },
  rpo: { targetMinutes: 15, observedMinutes: 5, ok: true },
  rto: { targetMinutes: 240, lastObservedMinutes: 42, maxObservedMinutes: 42, ok: true },
  lastRestore: null,
  alerts: [] as string[],
};

describe('BackupsOverview', () => {
  beforeEach(() => {
    vi.mocked(api.fetchRestoreExercises).mockResolvedValue([
      {
        id: 'e1',
        kind: 'mensuel',
        startedAt: '2026-11-15T02:00:00Z',
        finishedAt: '2026-11-15T02:42:00Z',
        durationMinutes: 42,
        status: 'reussi',
        backupName: null,
        targetTime: null,
        checksPassed: 16,
        checksTotal: 16,
        notes: null,
      },
    ]);
  });

  it('affiche RPO/RTO observés et l’historique des exercices', async () => {
    vi.mocked(api.fetchBackupStatus).mockResolvedValue(status);
    render(<BackupsOverview />);
    expect(
      await screen.findByText('Sauvegardes et reprise conformes aux objectifs.')
    ).toBeInTheDocument();
    expect(screen.getByText('RPO observé')).toBeInTheDocument();
    expect(screen.getByText('16 / 16')).toBeInTheDocument();
    expect(screen.getByText('Réussi')).toBeInTheDocument();
  });

  it('met les alertes en avant', async () => {
    vi.mocked(api.fetchBackupStatus).mockResolvedValue({
      ...status,
      alerts: ['Aucun exercice de restauration enregistré.'],
    });
    render(<BackupsOverview />);
    expect(
      await screen.findByText('Aucun exercice de restauration enregistré.')
    ).toBeInTheDocument();
    expect(screen.getByText('À surveiller')).toBeInTheDocument();
  });

  it('formate les durées', () => {
    expect(fmtMinutes(null)).toBe('—');
    expect(fmtMinutes(12)).toBe('12 min');
    expect(fmtMinutes(125)).toBe('2 h 05');
  });
});
