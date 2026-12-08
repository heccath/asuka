// Espace client (E6) — session dédiée aux clients finaux (jeton avec claim
// cid, distinct du jeton utilisateur du back-office) + accès au portefeuille.
import { API_URL } from './api';

const CLIENT_TOKEN_KEY = 'asuka_client_token';

export function getClientToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(CLIENT_TOKEN_KEY);
}

export function setClientToken(token: string): void {
  window.localStorage.setItem(CLIENT_TOKEN_KEY, token);
}

export function clearClientSession(): void {
  window.localStorage.removeItem(CLIENT_TOKEN_KEY);
}

/** Déconnexion : révoque d'abord la session côté serveur (le jeton volé cesse
 *  de fonctionner), puis efface le jeton local. L'effacement local a lieu même
 *  si l'API est injoignable : l'utilisateur doit toujours pouvoir sortir. */
export async function clientLogout(options: { allDevices?: boolean } = {}): Promise<void> {
  const token = getClientToken();
  if (token) {
    const path = options.allDevices
      ? '/api/v1/client/auth/logout-all'
      : '/api/v1/client/auth/logout';
    try {
      await fetch(`${API_URL}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // API injoignable : on efface quand même la session locale.
    }
  }
  clearClientSession();
}

function errorFrom(body: unknown, fallback: string): Error {
  if (body && typeof body === 'object') {
    const { error, message } = body as { error?: unknown; message?: unknown };
    if (typeof message === 'string' && message.length > 0) return new Error(message);
    if (typeof error === 'string' && error.length > 0) return new Error(error);
  }
  return new Error(fallback);
}

async function postJson<T>(path: string, payload: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) throw errorFrom(body, `API ${res.status} sur ${path}`);
  return body as T;
}

/** Demande de code de connexion par téléphone. */
export async function clientRequestOtp(phone: string): Promise<void> {
  await postJson('/api/v1/client/auth/request', { phone });
}

/** Vérifie le code et stocke le jeton client. */
export async function clientVerifyOtp(phone: string, code: string): Promise<void> {
  const result = await postJson<{ token: string }>('/api/v1/client/auth/verify', { phone, code });
  if (typeof result.token !== 'string' || !result.token) {
    throw new Error('Réponse de connexion invalide.');
  }
  setClientToken(result.token);
}

// Renouvellement du jeton d'accès (30 min) : une seule requête de renouvellement à
// la fois, partagée par tous les appels qui reçoivent un 401 en même temps.
let refreshInFlight: Promise<boolean> | null = null;

async function refreshClientToken(): Promise<boolean> {
  const token = getClientToken();
  if (!token) return false;
  try {
    const res = await fetch(`${API_URL}/api/v1/client/auth/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return false;
    const body = (await res.json().catch(() => null)) as { token?: unknown } | null;
    if (typeof body?.token !== 'string' || !body.token) return false;
    setClientToken(body.token);
    return true;
  } catch {
    return false;
  }
}

/** GET authentifié ; sur 401, renouvelle le jeton une fois puis rejoue la requête.
 *  Si le renouvellement échoue (session révoquée ou échue), la session locale est
 *  effacée : l'utilisateur doit se reconnecter avec un nouveau code. */
async function clientGet(path: string): Promise<Response> {
  const call = () =>
    fetch(`${API_URL}${path}`, {
      headers: { Authorization: `Bearer ${getClientToken() ?? ''}` },
    });
  const res = await call();
  if (res.status !== 401) return res;
  refreshInFlight ??= refreshClientToken().finally(() => {
    refreshInFlight = null;
  });
  if (await refreshInFlight) return call();
  clearClientSession();
  return res;
}

/** Portefeuille du client connecté (contrats, échéances, épargne). */
export async function clientPortfolio(): Promise<ClientPortfolio> {
  const res = await clientGet('/api/v1/client/me');
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) throw errorFrom(body, `API ${res.status} sur /api/v1/client/me`);
  return body as ClientPortfolio;
}

export interface ClientPortfolio {
  client: { id: string; name: string; phone: string };
  contracts: Array<{
    id: string;
    no: string;
    type: string;
    status: string;
    amount: number;
    /** Capital restant dû (intérêts imputés d'abord) — migration 0102, DEC-A14. */
    capitalOutstanding: number;
    interestRate: number;
    maturityDate: string | null;
  }>;
  installments: Array<{
    id: string;
    contractId: string;
    dueDate: string;
    total: number;
    paidAmount: number;
    status: string;
  }>;
  savings: Array<{
    id: string;
    accountNo: string;
    balance: number;
    blockedAmount: number;
    status: string;
  }>;
}

/** Données de démonstration (mode démo — aucune API requise). */
export const demoClientPortfolio: ClientPortfolio = {
  client: { id: 'demo', name: 'Awa Diop', phone: '+221 77 123 45 67' },
  contracts: [
    {
      id: 'demo-c1',
      no: 'CT-2025-0184',
      type: 'credit_individuel',
      status: 'actif',
      amount: 350000,
      capitalOutstanding: 322500,
      interestRate: 12,
      maturityDate: '2026-11-30',
    },
    {
      id: 'demo-c2',
      no: 'CT-2024-0412',
      type: 'credit_individuel',
      status: 'cloture',
      amount: 120000,
      capitalOutstanding: 0,
      interestRate: 12,
      maturityDate: '2025-06-30',
    },
  ],
  installments: [
    {
      id: 'demo-i1',
      contractId: 'demo-c1',
      dueDate: '2026-08-31',
      total: 27500,
      paidAmount: 0,
      status: 'en_retard',
    },
    {
      id: 'demo-i2',
      contractId: 'demo-c1',
      dueDate: '2026-09-30',
      total: 27500,
      paidAmount: 0,
      status: 'planifiee',
    },
  ],
  savings: [
    {
      id: 'demo-s1',
      accountNo: 'EP-000231',
      balance: 184500,
      blockedAmount: 25000,
      status: 'actif',
    },
  ],
};
