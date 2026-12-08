// Jeton client (espace client, E6) — JWT dédié aux clients (claims cid + jti).
//
// Secret DISTINCT de celui des utilisateurs internes (CLIENT_JWT_SECRET) : la
// compromission de l'un ne compromet plus l'autre, et chaque secret peut être
// roté sans couper l'autre population (plan-conformite.md V-03 / V-06).
//
// Le jeton est lié à une ligne `client_sessions` via `jti` : il ne suffit plus
// à lui seul, le serveur vérifie que la session n'est ni révoquée ni expirée
// (cf. ClientPortalService.authenticate).
import { jwtVerify, SignJWT } from 'jose';

import { getRequestEstablishmentSlug } from '../db/establishment-context.js';

/** Durée de vie d'un jeton d'accès : courte, le client le renouvelle sans nouveau
 *  code (POST /client/auth/refresh). Un jeton volé est donc exploitable peu de temps. */
export const CLIENT_ACCESS_TTL_SECONDS = 30 * 60;
/** Durée ABSOLUE d'une session, renouvellements compris : au-delà, nouveau code OTP. */
export const CLIENT_SESSION_MAX_SECONDS = 8 * 60 * 60;

if (process.env.NODE_ENV === 'production' && !process.env.CLIENT_JWT_SECRET) {
  throw new Error('CLIENT_JWT_SECRET est obligatoire en production.');
}

function getClientSecret(): Uint8Array {
  return new TextEncoder().encode(process.env.CLIENT_JWT_SECRET ?? 'dev-client-secret-change-me');
}

export interface ClientTokenPayload {
  cid: string;
  jti: string;
  est: string | null;
}

export async function signClientToken(
  clientId: string,
  jti: string,
  ttlSeconds: number = CLIENT_ACCESS_TTL_SECONDS
): Promise<string> {
  return new SignJWT({ cid: clientId, est: getRequestEstablishmentSlug() })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + Math.max(1, Math.floor(ttlSeconds)))
    .sign(getClientSecret());
}

/** Vérifie signature + expiration + forme. Ne consulte PAS la base : la
 *  révocation est contrôlée par ClientPortalService.authenticate. */
export async function verifyClientToken(
  token: string,
  options: { allowExpired?: boolean } = {}
): Promise<ClientTokenPayload | null> {
  try {
    // `allowExpired` sert UNIQUEMENT au renouvellement : un jeton d'accès échu de
    // moins de 8 h reste signé et lié à une session ; c'est la session serveur
    // (non révoquée, non expirée) qui fait foi, pas l'horloge du jeton.
    const { payload } = await jwtVerify(token, getClientSecret(), {
      clockTolerance: options.allowExpired ? CLIENT_SESSION_MAX_SECONDS : 0,
    });
    if (typeof payload.cid !== 'string' || !payload.cid) return null;
    if (typeof payload.jti !== 'string' || !payload.jti) return null;
    return {
      cid: payload.cid,
      jti: payload.jti,
      est: typeof payload.est === 'string' ? payload.est : null,
    };
  } catch {
    return null;
  }
}
