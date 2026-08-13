import { afterEach, describe, expect, it, vi } from 'vitest';

import { API_URL, apiFetch } from './api';

describe('Client API (SP2-T3)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('utilise http://localhost:4004 par défaut (NEXT_PUBLIC_API_URL absent en test)', () => {
    expect(API_URL).toBe('http://localhost:4004');
  });

  it('appelle `${API_URL}${path}` et parse le JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'ok' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const data = await apiFetch<{ status: string }>('/health');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4004/health',
      expect.objectContaining({ headers: expect.anything() })
    );
    expect(data).toEqual({ status: 'ok' });
  });

  it('envoie Content-Type application/json', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/x', { method: 'POST', body: '{}' });

    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it('jette une erreur avec le statut HTTP sur réponse non-2xx', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));

    let err: unknown;
    try {
      await apiFetch('/health');
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('API 503 sur /health');
  });
});
