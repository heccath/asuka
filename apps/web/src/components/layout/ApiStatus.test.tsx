import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiStatus } from './ApiStatus';

describe('ApiStatus (SP2-T3)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('affiche « API connectée » quand /health répond OK', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }));
    render(<ApiStatus />);
    expect(await screen.findByText('API connectée')).toBeInTheDocument();
  });

  it('affiche « API hors ligne » quand /health échoue', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    render(<ApiStatus />);
    expect(await screen.findByText('API hors ligne')).toBeInTheDocument();
  });
});
