import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as api from '../../lib/reporting';

import { ScheduledReportsPanel } from './ScheduledReportsPanel';

vi.mock('../../lib/reporting', () => ({
  fetchReportDefinitions: vi.fn(),
  fetchReportRuns: vi.fn(),
  createReportDefinitionApi: vi.fn(),
  deleteReportDefinitionApi: vi.fn(),
  runReportApi: vi.fn(),
  exportDefinitionCsv: vi.fn(),
  downloadRunCsv: vi.fn(),
}));

const def = {
  id: 'd1',
  name: 'Social hebdo',
  type: 'social' as const,
  periodicity: 'hebdomadaire' as const,
  recipients: [],
  format: 'csv',
  enabled: true,
  nextRunAt: '2026-11-28T00:00:00Z',
  createdAt: '2026-11-21T00:00:00Z',
};

describe('ScheduledReportsPanel', () => {
  beforeEach(() => {
    vi.mocked(api.fetchReportDefinitions).mockResolvedValue([def]);
    vi.mocked(api.fetchReportRuns).mockResolvedValue([
      {
        id: 'r1',
        definitionId: 'd1',
        runAt: '2026-11-21T10:00:00Z',
        fileRef: 'social-2026-11-21.csv',
      },
    ]);
    vi.mocked(api.runReportApi).mockResolvedValue({ runId: 'r2', type: 'social' });
    vi.mocked(api.downloadRunCsv).mockResolvedValue();
  });

  it('exécute à la demande et re-télécharge une exécution archivée', async () => {
    render(<ScheduledReportsPanel canConfigure canExport />);
    expect(await screen.findByText('social-2026-11-21.csv')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Exécuter' }));
    await waitFor(() => expect(api.runReportApi).toHaveBeenCalledWith('d1'));

    fireEvent.click(screen.getByRole('button', { name: 'Télécharger' }));
    await waitFor(() => expect(api.downloadRunCsv).toHaveBeenCalledWith('r1'));
  });

  it('sans permissions, ni création ni exécution ni suppression', async () => {
    render(<ScheduledReportsPanel canConfigure={false} canExport={false} />);
    await screen.findAllByText('Social hebdo');
    expect(screen.queryByRole('button', { name: 'Nouveau rapport' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Exécuter' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Supprimer' })).toBeNull();
  });
});
