// Jeton client (espace client, E6) — JWT dédié aux clients (claim cid), signé
// avec le même secret que les jetons utilisateurs mais vérifié séparément
// (les clients ne sont pas des users internes).
import { jwtVerify, SignJWT } from 'jose';

const CLIENT_TTL_SECONDS = 8 * 60 * 60;

function getClientSecret(): Uint8Array {
  return new TextEncoder().encode(process.env.JWT_SECRET ?? 'dev-secret-change-me');
}

export interface ClientTokenPayload {
  cid: string;
}

export async function signClientToken(clientId: string): Promise<string> {
  return new SignJWT({ cid: clientId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + CLIENT_TTL_SECONDS)
    .sign(getClientSecret());
}

export async function verifyClientToken(token: string): Promise<ClientTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getClientSecret());
    if (typeof payload.cid !== 'string' || !payload.cid) return null;
    return { cid: payload.cid };
  } catch {
    return null;
  }
}
