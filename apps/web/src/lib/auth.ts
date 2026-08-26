// Authentification web (refonte — page de login) : appel au contrat réel de
// l'API (auth.controller.ts) :
//   POST /api/v1/auth/login      → {token, expiresIn} ou {requiresOtp, expiresIn, delivery}
//   POST /api/v1/auth/otp/verify → {token, expiresIn}
//   POST /api/v1/auth/logout     → 204
// Le jeton est stocké par session.ts ; apiFetch l'attache ensuite (Bearer).
import { API_URL } from './api';
import { clearSession, getToken, restoreOriginalToken, setToken, stashOriginalToken } from './session';

export interface OtpChallenge {
  requiresOtp: true;
  expiresIn: number;
  delivery: string;
}

export interface SessionToken {
  token: string;
  expiresIn: number;
}

export type LoginResult = SessionToken | OtpChallenge;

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

/** Étape 1 — identifiant + mot de passe. Retourne le jeton, ou un défi OTP si
 * l'utilisateur a activé la double authentification. */
export async function login(identifier: string, password: string): Promise<LoginResult> {
  const result = await postJson<LoginResult>('/api/v1/auth/login', { identifier, password });
  if ('requiresOtp' in result && result.requiresOtp) return result;
  const token = (result as SessionToken).token;
  if (typeof token !== 'string' || token.length === 0) {
    throw new Error('Réponse de connexion invalide.');
  }
  setToken(token);
  return result;
}

/** Étape 2 (MFA) — code OTP reçu par SMS, puis jeton. */
export async function verifyOtp(identifier: string, code: string): Promise<SessionToken> {
  const result = await postJson<SessionToken>('/api/v1/auth/otp/verify', {
    identifier,
    purpose: 'login',
    code,
  });
  if (typeof result.token !== 'string' || result.token.length === 0) {
    throw new Error('Réponse de vérification invalide.');
  }
  setToken(result.token);
  return result;
}

/** Déconnexion — invalide la session côté API (best effort) puis locale
 * (jeton ET mode démo : sans cela, impossible de revenir à la page de login
 * depuis le mode « Explorer la démo »). */
export async function logout(): Promise<void> {
  const token = getToken();
  try {
    if (token) {
      await fetch(`${API_URL}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    }
  } catch {
    // réseau indisponible : on nettoie quand même la session locale
  }
  clearSession();
}

/** « Mot de passe oublié » : demande un code de réinitialisation (OTP). */
export async function forgotPassword(identifier: string): Promise<void> {
  await postJson('/api/v1/auth/forgot-password', { identifier });
}

/** Réinitialise le mot de passe avec le code reçu et le nouveau mot de passe. */
export async function resetPassword(
  identifier: string,
  otpCode: string,
  newPassword: string
): Promise<void> {
  await postJson('/api/v1/auth/reset-password', { identifier, otpCode, newPassword });
}

// ---------------------------------------------------------------------------
// Impersonation (migration 0036) : se connecter « en tant que » un autre compte.
// Le jeton d'impersonation porte l'identité de la cible ; l'ancien jeton est
// conservé (stash) pour revenir à son propre compte.
// ---------------------------------------------------------------------------

export interface ImpersonationResult {
  token: string;
  expiresIn: number;
  impersonatedBy: string;
  user: {
    id: string;
    email: string;
    firstName?: string | null;
    lastName?: string | null;
    level: string;
  };
}

/** Ouvre une session d'impersonation sur un compte cible (motif obligatoire).
 *  Retourne le nouveau jeton (celui de la cible). */
export async function startImpersonation(
  targetId: string,
  motif: string
): Promise<ImpersonationResult> {
  const token = getToken();
  const res = await fetch(`${API_URL}/api/v1/auth/impersonate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ targetId, motif }),
  });
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) throw errorFrom(body, `API ${res.status} sur /api/v1/auth/impersonate`);
  const result = body as ImpersonationResult;
  if (typeof result.token !== 'string' || result.token.length === 0) {
    throw new Error('Réponse d\'impersonation invalide.');
  }
  stashOriginalToken();
  setToken(result.token);
  return result;
}

/** Met fin à la session d'impersonation courante et restaure le compte original. */
export async function stopImpersonation(): Promise<void> {
  const token = getToken();
  try {
    if (token) {
      await fetch(`${API_URL}/api/v1/auth/impersonate/stop`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    }
  } catch {
    // réseau indisponible : on restaure quand même le compte local
  }
  restoreOriginalToken();
}

// ---------------------------------------------------------------------------
// Invitation : vérification et acceptation du lien d'invitation.
// ---------------------------------------------------------------------------

export interface InviteInfo {
  valid: boolean;
  email: string | null;
  expiresAt: string | null;
}

/** Vérifie la validité du token d'invitation (GET /api/v1/auth/invite/verify). */
export async function verifyInvite(token: string): Promise<InviteInfo> {
  const res = await fetch(`${API_URL}/api/v1/auth/invite/verify?token=${encodeURIComponent(token)}`);
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) throw errorFrom(body, `API ${res.status} sur /api/v1/auth/invite/verify`);
  return body as InviteInfo;
}

/** Accepte l'invitation : définit le mot de passe à l'aide du token. */
export async function acceptInvite(token: string, password: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/v1/auth/invite/accept`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, password }),
  });
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) throw errorFrom(body, `API ${res.status} sur /api/v1/auth/invite/accept`);
}
