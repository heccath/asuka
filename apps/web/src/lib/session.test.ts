import { afterEach, describe, expect, it } from 'vitest';

import { clearSession, enterDemo, getToken, isDemoSession, setToken } from './session';

describe('session web (refonte)', () => {
  afterEach(() => {
    clearSession();
  });

  it('setToken / getToken : le jeton est persisté', () => {
    expect(getToken()).toBeNull();
    setToken('jwt-1');
    expect(getToken()).toBe('jwt-1');
  });

  it('enterDemo : active le mode démo et retire un éventuel jeton', () => {
    setToken('jwt-1');
    enterDemo();
    expect(isDemoSession()).toBe(true);
    expect(getToken()).toBeNull();
  });

  it('setToken désactive le mode démo', () => {
    enterDemo();
    setToken('jwt-2');
    expect(isDemoSession()).toBe(false);
    expect(getToken()).toBe('jwt-2');
  });

  it('clearSession : tout est retiré', () => {
    setToken('jwt-1');
    enterDemo();
    clearSession();
    expect(getToken()).toBeNull();
    expect(isDemoSession()).toBe(false);
  });
});
