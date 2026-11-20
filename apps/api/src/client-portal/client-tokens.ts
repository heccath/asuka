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

export const CLIENT_TTL_SECONDS = 8 * 60 * 60;

if (process.env.NODE_ENV === 'production' && !process.env.CLIENT_JWT_SECRET) {
  throw new Error('CLIENT_JWT_SECRET est obligatoire en production.');
}

function getClientSecret(): Uint8Array {
  return new TextEncoder().encode(process.env.CLIENT_JWT_SECRET ?? 'dev-client-secret-change-me');
}

export interface ClientTokenPayload {
  cid: string;
  jti: string;
}

export async function signClientToken(clientId: string, jti: string): Promise<string> {
  return new SignJWT({ cid: clientId })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + CLIENT_TTL_SECONDS)
    .sign(getClientSecret());
}

/** Vérifie signature + expiration + forme. Ne consulte PAS la base : la
 *  révocation est contrôlée par ClientPortalService.authenticate. */
export async function verifyClientToken(token: string): Promise<ClientTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getClientSecret());
    if (typeof payload.cid !== 'string' || !payload.cid) return null;
    if (typeof payload.jti !== 'string' || !payload.jti) return null;
    return { cid: payload.cid, jti: payload.jti };
  } catch {
    return null;
  }
}
