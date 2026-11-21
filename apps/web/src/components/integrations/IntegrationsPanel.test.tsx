import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as api from '../../lib/integrations';

import { IntegrationsPanel } from './IntegrationsPanel';

vi.mock('../../lib/integrations', () => ({
  fetchProviders: vi.fn(),
  fetchIntegrations: vi.fn(),
  configureIntegrationApi: vi.fn(),
  testIntegrationApi: vi.fn(),
  activateIntegrationApi: vi.fn(),
  suspendIntegrationApi: vi.fn(),
}));

const wave = {
  id: 'p1',
  code: 'WAVE',
  name: 'Wave',
  category: 'mobile_money',
  isAggregator: false,
};
const tested = {
  id: 'i1',
  provider: { code: 'WAVE', name: 'Wave', category: 'mobile_money', isAggregator: false },
  environment: 'sandbox' as const,
  status: 'tested' as const,
  merchantCode: 'SN-WAVE-001',
  sandboxValidatedAt: '2026-11-20T10:00:00Z',
  activatedAt: null,
  thresholds: {},
  fees: {},
  hasCredentials: true,
};

describe('IntegrationsPanel', () => {
  beforeEach(() => {
    vi.mocked(api.fetchProviders).mockResolvedValue([wave]);
    vi.mocked(api.fetchIntegrations).mockResolvedValue([tested]);
    vi.mocked(api.activateIntegrationApi).mockResolvedValue({ ...tested, status: 'active' });
  });

  it('masque les secrets et active en production après confirmation', async () => {
    render(<IntegrationsPanel canConfigure />);
    expect(await screen.findByText('Enregistrés (masqués)')).toBeInTheDocument();
    expect(screen.getByText('Testée en sandbox')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Activer en production' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Activer' }));
    await waitFor(() => expect(api.activateIntegrationApi).toHaveBeenCalledWith('i1'));
  });

  it('sans droit de configuration, aucune action n’est proposée', async () => {
    render(<IntegrationsPanel canConfigure={false} />);
    await screen.findByText('Enregistrés (masqués)');
    expect(screen.queryByRole('button', { name: 'Activer en production' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reconfigurer' })).toBeNull();
  });
});
