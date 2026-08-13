// Session web (refonte — page de login) : jeton d'accès + mode démo dans
// localStorage. Le jeton est attaché par apiFetch (Authorization Bearer) ;
// le mode démo (bouton « Explorer la démo ») permet de parcourir l'app sans
// backend (données fictives des écrans, comme avant la refonte).
const TOKEN_KEY = 'asuka.auth.token';
const DEMO_KEY = 'asuka.auth.demo';

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  window.localStorage.setItem(TOKEN_KEY, token);
  window.localStorage.removeItem(DEMO_KEY);
}

export function clearToken(): void {
  window.localStorage.removeItem(TOKEN_KEY);
}

export function isDemoSession(): boolean {
  return typeof window !== 'undefined' && window.localStorage.getItem(DEMO_KEY) === '1';
}

export function enterDemo(): void {
  window.localStorage.setItem(DEMO_KEY, '1');
  window.localStorage.removeItem(TOKEN_KEY);
}

export function clearSession(): void {
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(DEMO_KEY);
}
