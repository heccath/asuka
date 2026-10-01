// Chiffrement des secrets d'intégration (SP17, integrations.md §7 « secrets
// chiffrés ») : AES-256-GCM (authentifié) via node:crypto — la clé vient de
// INTEGRATION_SECRET_KEY (hex 64 = 32 octets) avec un repli de dev clairement
// signalé. Format stocké : `iv.base64:tag.base64:cipher.base64`.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const KEY_HEX = process.env.INTEGRATION_SECRET_KEY ?? 'dev-integration-secret-key-0123456789abcdef';
if (
  KEY_HEX === 'dev-integration-secret-key-0123456789abcdef' &&
  process.env.NODE_ENV === 'production'
) {
  // eslint-disable-next-line no-console
  console.error(
    '[crypto] ⚠️ INTEGRATION_SECRET_KEY non défini en production — secrets non protégés.'
  );
}

/** Dérive une clé de 32 octets (SHA-256) depuis la variable d'environnement. */
function deriveKey(): Buffer {
  return createHash('sha256').update(KEY_HEX).digest();
}

/** Chiffre un secret (AES-256-GCM) → `iv:tag:cipher` (base64). */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join(':');
}

/** Déchiffre un secret chiffré par encryptSecret. */
export function decryptSecret(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(':');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Secret chiffré invalide.');
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
  return dec.toString('utf8');
}

/**
 * Chiffre récursivement les valeurs de type « secret » d'un objet credentials
 * (ex. { apiKey, apiSecret, username, password }) — les champs non sensibles
 * (merchantCode, endpoint) restent en clair.
 */
const SECRET_KEYS = new Set([
  'apikey',
  'apisecret',
  'secret',
  'password',
  'token',
  'clientsecret',
  'username',
]);

export function encryptCredentials(credentials: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(credentials ?? {})) {
    if (typeof value === 'string' && SECRET_KEYS.has(key.toLowerCase())) {
      out[key] = encryptSecret(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}
