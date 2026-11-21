import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as api from '../../lib/campaigns';

import { CampaignsPanel } from './CampaignsPanel';

vi.mock('../../lib/campaigns', () => ({
  fetchCampaigns: vi.fn(),
  fetchCampaign: vi.fn(),
  fetchCampaignTemplates: vi.fn(),
  previewAudienceApi: vi.fn(),
  createCampaignApi: vi.fn(),
  updateCampaignApi: vi.fn(),
  scheduleCampaignApi: vi.fn(),
  cancelCampaignApi: vi.fn(),
  runCampaignApi: vi.fn(),
  deleteCampaignApi: vi.fn(),
}));

const campaign = {
  id: 'c1',
  name: 'Relance impayés',
  status: 'en_preparation' as const,
  channel: 'sms' as const,
  templateCode: null,
  messageBody: 'Bonjour {prenom}',
  audience: { segment: 'clients_en_retard' as const, minDaysOverdue: 5 },
  scheduledAt: '2030-01-01T08:00:00Z',
  recurrence: 'unique' as const,
  nextRunAt: null,
  lastRunAt: null,
  endsAt: null,
  createdAt: '2026-11-21T00:00:00Z',
  stats: { envoye: 3, echec: 1, ignore: 2 },
};

describe('CampaignsPanel', () => {
  beforeEach(() => {
    vi.mocked(api.fetchCampaigns).mockResolvedValue([campaign]);
    vi.mocked(api.fetchCampaignTemplates).mockResolvedValue([]);
    vi.mocked(api.scheduleCampaignApi).mockResolvedValue({ ...campaign, status: 'active' });
    vi.mocked(api.runCampaignApi).mockResolvedValue({
      runId: 'r1',
      total: 6,
      envoye: 5,
      echec: 1,
      ignore: 0,
    });
    vi.mocked(api.fetchCampaign).mockResolvedValue({
      campaign,
      dispatches: [
        {
          id: 'd1',
          runId: 'r1',
          clientId: 'x',
          clientName: 'Awa Diop',
          channel: 'sms',
          contact: '+221770000001',
          status: 'echec',
          error: 'Passerelle indisponible',
          createdAt: '2026-11-21T10:00:00Z',
        },
      ],
    });
  });

  it('affiche le suivi des envois et planifie un brouillon', async () => {
    render(<CampaignsPanel canCreate canRun />);
    expect(await screen.findByText('Relance impayés')).toBeInTheDocument();
    expect(screen.getByText('3 envoyés · 1 échecs · 2 ignorés')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Planifier' }));
    await waitFor(() => expect(api.scheduleCampaignApi).toHaveBeenCalledWith('c1'));

    fireEvent.click(screen.getByRole('button', { name: 'Suivi' }));
    expect(await screen.findByText('Passerelle indisponible')).toBeInTheDocument();
    expect(screen.getByText('Awa Diop')).toBeInTheDocument();
  });

  it('exige une confirmation avant « Lancer maintenant » et rend compte du résultat', async () => {
    render(<CampaignsPanel canCreate canRun />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lancer maintenant' }));
    expect(api.runCampaignApi).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Lancer' }));
    await waitFor(() => expect(api.runCampaignApi).toHaveBeenCalledWith('c1'));
    expect(
      await screen.findByText('Envoi terminé : 5 envoyés, 1 échecs, 0 ignorés.')
    ).toBeInTheDocument();
  });

  it('masque les actions d’écriture sans permission', async () => {
    render(<CampaignsPanel canCreate={false} canRun={false} />);
    await screen.findByText('Relance impayés');
    expect(screen.queryByRole('button', { name: 'Nouvelle campagne' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lancer maintenant' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Planifier' })).toBeNull();
  });
});
