// Jetons d'accès (bearer style OAuth2 — ADR-002/003) signés HS256 (jose, ESM).
// Le tenant est dérivé du jeton à chaque requête (ADR-003), jamais du corps.
// Chaque jeton porte un jti (user_sessions.token_jti) : la révocation à
// distance (security.md §2) se fait en posant revoked_at sur la session.
import { randomUUID } from 'node:crypto';

import { jwtVerify, SignJWT } from 'jose';

import { getRequestEstablishmentSlug, getRequestPool } from '../db/establishment-context.js';

export const ACCESS_TOKEN_TTL_SECONDS = 8 * 60 * 60; // 8 h

// Garde-fou : la clé de signature ne doit JAMAIS être celle de dev en production.
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET est obligatoire en production.');
}
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? 'dev-secret-change-me');

export interface AccessTokenPayload {
  sub: string; // user id (le compte impersonné si imp renseigné)
  sid: string | null; // structure id (scopage par structure — migration 0005)
  lvl: string; // user level (user_level)
  jti: string; // id de session (user_sessions.token_jti)
  imp: string | null; // impersonator id (acteur réel — migration 0036)
  est: string | null; // slug IMF (PLAN-P4-connexion) — null en mono-IMF
}

export async function createSession(
  userId: string,
  ip: string | null,
  userAgent: string | null,
  impersonatorId: string | null = null
): Promise<{ jti: string; expiresAt: Date }> {
  const jti = randomUUID();
  const expiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000);
  await getRequestPool().query(
    `INSERT INTO user_sessions (user_id, token_jti, ip, user_agent, expires_at, impersonator_id)
     VALUES ($1::uuid, $2, $3, $4, $5, $6::uuid)`,
    [userId, jti, ip, userAgent, expiresAt, impersonatorId]
  );
  return { jti, expiresAt };
}

export async function signAccessToken(payload: {
  userId: string;
  structureId: string | null;
  level: string;
  jti: string;
  impersonatorId?: string | null;
  establishmentSlug?: string | null;
}): Promise<string> {
  return new SignJWT({
    // `tid` (tenant) retiré : il n'y a plus qu'un opérateur (ADR-007).
    sid: payload.structureId,
    lvl: payload.level,
    imp: payload.impersonatorId ?? null,
    // slug IMF (PLAN-P4-connexion) : explicite si fourni, sinon celui résolu
    // pour la requête courante (establishmentMiddleware) — un appelant qui ne
    // sait rien du multi-IMF (code existant) obtient quand même le bon claim.
    est: payload.establishmentSlug ?? getRequestEstablishmentSlug(),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.userId)
    .setJti(payload.jti)
    .setIssuedAt()
    .setExpirationTime(new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000))
    .sign(secret);
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret);
    if (typeof payload.sub !== 'string' || typeof payload.jti !== 'string') {
      return null;
    }
    return {
      sub: payload.sub,
      sid: typeof payload.sid === 'string' ? payload.sid : null,
      lvl: typeof payload.lvl === 'string' ? payload.lvl : '',
      jti: payload.jti,
      imp: typeof payload.imp === 'string' ? payload.imp : null,
      est: typeof payload.est === 'string' ? payload.est : null,
    };
  } catch {
    return null;
  }
}

/** La session du jeton est-elle encore active (non révoquée, non expirée) ? */
export async function sessionIsValid(jti: string): Promise<boolean> {
  const res = await getRequestPool().query<{ n: number }>(
    `SELECT count(*)::int AS n FROM user_sessions
     WHERE token_jti = $1 AND revoked_at IS NULL AND expires_at > now()`,
    [jti]
  );
  return res.rows[0].n > 0;
}

/** Révoque une session (logout, ou désactivation d'utilisateur — US-P-12). */
export async function revokeSession(jti: string): Promise<void> {
  await getRequestPool().query(`UPDATE user_sessions SET revoked_at = now() WHERE token_jti = $1`, [
    jti,
  ]);
}

/** Révoque toutes les sessions d'un utilisateur (déconnexion globale — §2).
 *  Utilisé à la désactivation d'un compte (US-P-12). */
export async function revokeAllUserSessions(userId: string): Promise<void> {
  await getRequestPool().query(
    `UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1::uuid`,
    [userId]
  );
}
