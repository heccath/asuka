// Tests d'intégration du socle d'authentification (SP1-T3) — s'exécutent sur
// la base locale asuka (comme db.test.ts). Ignorés si la base est injoignable.
//
// Les services utilisent le pool applicatif (asuka_app) + fonctions SECURITY
// DEFINER (0003_auth) ; les données de test sont créées/nettoyées côté admin.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { setOtpSender, type OtpSender } from './otp.js';
import { hashPassword, validatePassword } from './password.js';
import { completeLoginWithOtp, login, logout, MAX_FAILED_ATTEMPTS } from './service.js';
import { sessionIsValid, verifyAccessToken } from './tokens.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';

class CapturingOtpSender implements OtpSender {
  sent: { recipient: string; purpose: string; code: string }[] = [];

  send(p: { recipient: string; purpose: string; code: string }): Promise<void> {
    this.sent.push(p);
    return Promise.resolve();
  }

  last(purpose: string): string | undefined {
    return [...this.sent].reverse().find(s => s.purpose === purpose)?.code;
  }
}

const sender = new CapturingOtpSender();

let admin: Client;
let reachable = true;

let tenantId: string;
let structureId: string;
let plainUser: { id: string; email: string; password: string };
let mfaUser: { id: string; email: string; password: string };
let lockedUser: { id: string; email: string; password: string };

async function createUser(
  email: string,
  password: string,
  opts: { mfa?: boolean } = {}
): Promise<{ id: string; email: string; password: string }> {
  const hash = await hashPassword(password);
  const res = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status, mfa_enabled)
     VALUES ($1, $2, 'operateur', $3, NULL, $4, 'actif', $5) RETURNING id`,
    [tenantId, structureId, email, hash, opts.mfa ?? false]
  );
  return { id: res.rows[0].id, email, password };
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  setOtpSender(sender);

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTA', 'Tenant auth', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'siege', 'Siège auth') RETURNING id`,
    [tenantId]
  );
  structureId = s.rows[0].id;

  plainUser = await createUser('plain@asuka.test', 'MotDePasse1!');
  mfaUser = await createUser('mfa@asuka.test', 'MotDePasse1!', { mfa: true });
  lockedUser = await createUser('locked@asuka.test', 'MotDePasse1!');
});

afterAll(async () => {
  if (!reachable) return;
  try {
    const ids = [plainUser.id, mfaUser.id, lockedUser.id];
    // audit_log est en écriture seule (migration 0006) : le nettoyage des
    // données de test passe par le mode maintenance (reservé aux recettes).
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query(`DELETE FROM audit_log WHERE user_id = ANY($1::uuid[])`, [ids]);
    await admin.query(`DELETE FROM otp_codes WHERE user_id = ANY($1::uuid[])`, [ids]);
    await admin.query(`DELETE FROM user_sessions WHERE user_id = ANY($1::uuid[])`, [ids]);
    await admin.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [ids]);
    await admin.query(`DELETE FROM structures WHERE id = $1`, [structureId]);
    await admin.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
  } finally {
    await admin.end();
  }
});

describe('Politique de mot de passe (security.md §2)', () => {
  it('rejette un mot de passe faible', () => {
    expect(validatePassword('abc').length).toBeGreaterThan(0);
  });

  it('accepte un mot de passe robuste', () => {
    expect(validatePassword('MotDePasse1!')).toEqual([]);
  });
});

describe('Login (identifiant + mot de passe)', () => {
  it('échoue avec des identifiants invalides (401) et trace l’audit', async () => {
    if (!reachable) return;
    await expect(login('inconnu@asuka.test', 'MotDePasse1!', 'test')).rejects.toMatchObject({
      code: 'invalid_credentials',
      status: 401,
    });
    await expect(login(plainUser.email, 'mauvais-mot-de-passe', 'test')).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
    const res = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE user_id = $1::uuid AND action = 'auth.login_failed'`,
      [plainUser.id]
    );
    expect(res.rows[0].n).toBeGreaterThan(0);
  });

  it('réussit sans MFA → jeton + session active', async () => {
    if (!reachable) return;
    const result = await login(plainUser.email, plainUser.password, 'test');
    expect(result).not.toHaveProperty('requiresOtp');
    if ('token' in result) {
      const payload = await verifyAccessToken(result.token);
      expect(payload?.sub).toBe(plainUser.id);
      expect(payload?.tid).toBe(tenantId);
      await expect(sessionIsValid(payload?.jti ?? '')).resolves.toBe(true);
    }
    const row = await admin.query<{ failed_attempts: number; last_login_at: Date | null }>(
      `SELECT failed_attempts, last_login_at FROM users WHERE id = $1::uuid`,
      [plainUser.id]
    );
    expect(row.rows[0].failed_attempts).toBe(0);
    expect(row.rows[0].last_login_at).not.toBeNull();
  });

  it(`verrouille le compte après ${MAX_FAILED_ATTEMPTS} échecs`, async () => {
    if (!reachable) return;
    for (let i = 1; i <= MAX_FAILED_ATTEMPTS; i += 1) {
      await expect(login(lockedUser.email, 'mauvais-mot-de-passe', 'test')).rejects.toMatchObject({
        code: i < MAX_FAILED_ATTEMPTS ? 'invalid_credentials' : 'account_locked',
        status: i < MAX_FAILED_ATTEMPTS ? 401 : 423,
      });
    }
    // Même avec le bon mot de passe, le compte reste verrouillé
    await expect(login(lockedUser.email, lockedUser.password, 'test')).rejects.toMatchObject({
      code: 'account_locked',
      status: 423,
    });
  });

  it('compte inactif refusé', async () => {
    if (!reachable) return;
    await admin.query(`UPDATE users SET status = 'desactive' WHERE id = $1::uuid`, [mfaUser.id]);
    await expect(login(mfaUser.email, mfaUser.password, 'test')).rejects.toMatchObject({
      code: 'account_inactive',
    });
    await admin.query(`UPDATE users SET status = 'actif' WHERE id = $1::uuid`, [mfaUser.id]);
  });
});

describe('Login MFA + OTP (security.md §8.1)', () => {
  it('login MFA → requiresOtp + code émis, pas de jeton', async () => {
    if (!reachable) return;
    const result = await login(mfaUser.email, mfaUser.password, 'test');
    expect(result).toMatchObject({ requiresOtp: true, delivery: 'sms' });
    expect(sender.last('login')).toBeDefined();
  });

  it('mauvais code OTP → otp_invalid (400)', async () => {
    if (!reachable) return;
    await expect(completeLoginWithOtp(mfaUser.email, '000000', 'test')).rejects.toMatchObject({
      code: 'otp_invalid',
      status: 400,
    });
  });

  it('bon code OTP → jeton délivré', async () => {
    if (!reachable) return;
    await login(mfaUser.email, mfaUser.password, 'test'); // émet un nouveau code
    const code = sender.last('login');
    const result = await completeLoginWithOtp(mfaUser.email, code ?? '', 'test');
    expect('token' in result).toBe(true);
    if ('token' in result) {
      const payload = await verifyAccessToken(result.token);
      await expect(sessionIsValid(payload?.jti ?? '')).resolves.toBe(true);
    }
  });
});

describe('Sessions (révocation — security.md §2)', () => {
  it('logout révoque la session courante', async () => {
    if (!reachable) return;
    const result = await login(plainUser.email, plainUser.password, 'test');
    if (!('token' in result)) throw new Error('jeton attendu');
    const payload = await verifyAccessToken(result.token);
    expect(payload).not.toBeNull();
    await logout(payload?.jti ?? '');
    await expect(sessionIsValid(payload?.jti ?? '')).resolves.toBe(false);
  });

  it('rejette un jeton invalide', async () => {
    await expect(verifyAccessToken('jeton.faux.invalide')).resolves.toBeNull();
  });

  it('rejette un jeton signé mais inconnu en session', async () => {
    if (!reachable) return;
    await expect(sessionIsValid('jti-inexistant')).resolves.toBe(false);
  });
});
