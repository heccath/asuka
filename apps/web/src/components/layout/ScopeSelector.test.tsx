// Régression : le ScopeSelector est monté dans l'AppShell, donc sur TOUTES
// les pages. `/api/v1/structures` exige `parametrage.lire` — sans garde-fou,
// un rôle de terrain (chef d'agence, DG caisse…) déclenchait un 403 sur chaque
// navigation. Ces tests verrouillent les deux branches.
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScopeSelector } from './ScopeSelector';

interface SessionMock {
  isDemo: boolean;
  permissions: { module: string; action: string }[];
}

const useSession = vi.hoisted(() => vi.fn<() => SessionMock>());

// Le mock délègue à `useSession` : chaque test fixe ainsi la session voulue
// (avant, la fabrique renvoyait toujours `permissions: []`).
vi.mock('../auth/AuthGate', () => ({
  useSession: () => useSession(),
}));

vi.mock('../../lib/structures', () => ({
  fetchStructures: vi.fn(),
}));

const { fetchStructures } = await import('../../lib/structures');
const mockedFetchStructures = vi.mocked(fetchStructures);

const AGENCE = {
  id: 'agence-1',
  parentId: null,
  type: 'agence',
  name: 'Agence Dakar',
  zone: 'Dakar',
  active: true,
};

beforeEach(() => {
  window.localStorage.clear();
  useSession.mockReturnValue({
    isDemo: false,
    permissions: [{ module: 'parametrage', action: 'lire' }],
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('ScopeSelector (garde-fou parametrage.lire)', () => {
  it('n’appelle PAS /api/v1/structures sans la permission parametrage.lire', async () => {
    useSession.mockReturnValue({
      isDemo: false,
      permissions: [{ module: 'caisse', action: 'lire' }],
    });

    render(<ScopeSelector />);

    // Le composant ne rend rien : aucun sélecteur, aucun appel réseau.
    expect(screen.queryByLabelText('Périmètre de consultation')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mockedFetchStructures).not.toHaveBeenCalled();
    });
  });

  it('charge les structures et affiche le sélecteur avec la permission', async () => {
    mockedFetchStructures.mockResolvedValue([
      { ...AGENCE, id: 'siege-1', type: 'siege', name: 'Siège' },
      AGENCE,
    ]);

    render(<ScopeSelector />);

    expect(await screen.findByLabelText('Périmètre de consultation')).toBeInTheDocument();
    expect(mockedFetchStructures).toHaveBeenCalledTimes(1);
  });

  it('ne rend rien quand une seule structure est visible (pas d’intérêt)', async () => {
    mockedFetchStructures.mockResolvedValue([AGENCE]);

    render(<ScopeSelector />);

    await waitFor(() => {
      expect(mockedFetchStructures).toHaveBeenCalled();
    });
    expect(screen.queryByLabelText('Périmètre de consultation')).not.toBeInTheDocument();
  });

  it('utilise les structures de démo en mode démo, sans appel API', async () => {
    useSession.mockReturnValue({
      isDemo: true,
      permissions: [{ module: 'parametrage', action: 'lire' }],
    });

    render(<ScopeSelector />);

    expect(await screen.findByLabelText('Périmètre de consultation')).toBeInTheDocument();
    expect(mockedFetchStructures).not.toHaveBeenCalled();
  });
});
