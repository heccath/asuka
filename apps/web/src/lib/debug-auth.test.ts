import { afterEach, describe, expect, it, vi } from 'vitest';

import { login } from './auth';
import { clearSession } from './session';

describe('debug', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearSession();
  });

  it('capture le rejet', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ error: 'identifier et password sont requis.' }),
        text: async () => '',
      })
    );
    let err: unknown;
    try {
      await login('', '');
    } catch (e) {
      err = e;
    }
    console.log('REJET:', err, 'instanceof Error:', err instanceof Error);
    if (err instanceof Error) console.log('MESSAGE:', err.message);
    expect(err).toBeInstanceOf(Error);
    await expect(login('', '')).rejects.toThrow('identifier et password sont requis.');
  });
});
