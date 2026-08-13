import { afterEach, describe, expect, it, vi } from 'vitest';

import { login, logout, verifyOtp } from './auth';
import { clearSession, getToken } from './session';

function mockFetchOnce(response: {
  ok: boolean;
  status?: number;
  body?: unknown;
  raw?: string;
}): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: response.ok,
    status: response.status ?? 200,
    json: async () => response.body ?? {},
    text: async () => response.raw ?? '',
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('auth web (refonte — page de connexion)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearSession();
  });

  it('login sans MFA → jeton stocké (localStorage)', async () => {
    mockFetchOnce({ ok: true, body: { token: 'jwt-abc', expiresIn: 3600 } });

    const result = await login('m.ndiaye@imf-dakar.sn', 'secret');

    expect(result).toMatchObject({ token: 'jwt-abc' });
    expect(getToken()).toBe('jwt-abc');
  });

  it('login MFA → défi OTP, aucun jeton stocké', async () => {
    mockFetchOnce({
      ok: true,
      body: { requiresOtp: true, expiresIn: 300, delivery: 'sms' },
    });

    const result = await login('m.ndiaye@imf-dakar.sn', 'secret');

    expect(result).toMatchObject({ requiresOtp: true, delivery: 'sms' });
    expect(getToken()).toBeNull();
  });

  it('verifyOtp (2ᵉ étape) → jeton stocké', async () => {
    mockFetchOnce({ ok: true, body: { token: 'jwt-otp', expiresIn: 3600 } });

    const result = await verifyOtp('m.ndiaye@imf-dakar.sn', '123456');

    expect(result.token).toBe('jwt-otp');
    expect(getToken()).toBe('jwt-otp');
  });

  it('login refusé (400 single-key) → erreur avec le message du contrat', async () => {
    mockFetchOnce({
      ok: false,
      status: 400,
      body: { error: 'identifier et password sont requis.' },
    });

    await expect(login('', '')).rejects.toThrow('identifier et password sont requis.');
    expect(getToken()).toBeNull();
  });

  it('login refusé (401) → erreur {error, message}', async () => {
    mockFetchOnce({
      ok: false,
      status: 401,
      body: { error: 'invalid_credentials', message: 'Identifiants incorrects.' },
    });

    await expect(login('a@b.c', 'bad')).rejects.toThrow('Identifiants incorrects.');
  });

  it('logout → appelle POST /auth/logout avec le Bearer puis vide la session', async () => {
    mockFetchOnce({ ok: true, body: { token: 'jwt-x', expiresIn: 3600 } });
    await login('a@b.c', 'secret');
    expect(getToken()).toBe('jwt-x');

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);

    await logout();

    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toContain('/api/v1/auth/logout');
    expect(call?.[1]).toMatchObject({ headers: { Authorization: 'Bearer jwt-x' } });
    expect(getToken()).toBeNull();
  });

  it('logout reste robuste si l’API est injoignable (session locale nettoyée)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    await expect(logout()).resolves.toBeUndefined();
    expect(getToken()).toBeNull();
  });
});
