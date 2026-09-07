// Tests d'intégration — réinitialisation de mot de passe (P7/E7, migration 0022) :
//   1. forgotPassword : émet un OTP purpose 'reset_password' ;
//   2. resetPassword avec un mauvais code → otp_invalid ;
//   3. resetPassword avec un mot de passe trop faible → weak_password ;
//   4. resetPassword valide : hash changé, sessions révoquées, connexion OK
//      avec le nouveau mot de passe.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashOtpCode, setOtpSender, type OtpSender } from './otp.js';
import { hashPassword, verifyPassword } from './password.js';
import { forgotPassword, login, resetPassword } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';

let admin: Client;
let reachable = true;

let tenantId: string;
let structureId: string;
let userId: string;
let email: string;

const OLD_PASSWORD = 'AncienMotDePasse1!';
const NEW_PASSWORD = 'NouveauMotDePasse1!';

const silentSender: OtpSender = {
  async send() {
    // codes capturés par les tests via l'insertion directe en base
  },
};

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL, options: '-c timezone=UTC' });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  setOtpSender(silentSender);

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTRS', 'Tenant Reset', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'siege', 'Siège reset') RETURNING id`,
    [tenantId]
  );
  structureId = s.rows[0].id;
  email = 'reset@asuka.test';
  const u = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status, mfa_enabled)
     VALUES ($1, $2, 'operateur', $3, $4, 'actif', false) RETURNING id`,
    [tenantId, structureId, email, await hashPassword(OLD_PASSWORD)]
  );
  userId = u.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query(`DELETE FROM audit_log WHERE user_id = $1::uuid`, [userId]);
    await admin.query(`DELETE FROM otp_codes WHERE user_id = $1::uuid`, [userId]);
    await admin.query(`DELETE FROM user_sessions WHERE user_id = $1::uuid`, [userId]);
    await admin.query(`DELETE FROM users WHERE id = $1::uuid`, [userId]);
    await admin.query(`DELETE FROM structures WHERE id = $1::uuid`, [structureId]);
    await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [tenantId]);
  } finally {
    await admin.end();
  }
});

describe('réinitialisation de mot de passe (E7)', () => {
  it.skipIf(!reachable)('forgotPassword émet un OTP reset_password', async () => {
    const result = await forgotPassword(email);
    expect(result.expiresIn).toBeGreaterThan(0);
    const otp = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM otp_codes WHERE user_id = $1::uuid AND purpose = 'reset_password' AND verified_at IS NULL`,
      [userId]
    );
    expect(otp.rows[0].n).toBeGreaterThan(0);
  });

  it.skipIf(!reachable)('refuse un mauvais code OTP', async () => {
    await expect(resetPassword(email, '999999', NEW_PASSWORD)).rejects.toThrow(
      /Code incorrect|expiré|tentatives/
    );
  });

  it.skipIf(!reachable)('refuse un mot de passe trop faible', async () => {
    await admin.query(
      `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
       VALUES ($1::uuid, 'reset_password', $2, now() + interval '5 minutes')`,
      [userId, hashOtpCode('000000')]
    );
    await expect(resetPassword(email, '000000', 'faible')).rejects.toThrow(
      /majuscule|8 caractères/
    );
  });

  it.skipIf(!reachable)('réinitialise : hash changé, sessions révoquées, login OK', async () => {
    // Session active avant la réinitialisation.
    await admin.query(
      `INSERT INTO user_sessions (user_id, token_jti, expires_at) VALUES ($1::uuid, 'jti-reset', now() + interval '1 hour')`,
      [userId]
    );
    await admin.query(
      `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
       VALUES ($1::uuid, 'reset_password', $2, now() + interval '5 minutes')`,
      [userId, hashOtpCode('000000')]
    );

    await resetPassword(email, '000000', NEW_PASSWORD);

    const row = await admin.query<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1::uuid`,
      [userId]
    );
    expect(await verifyPassword(NEW_PASSWORD, row.rows[0].password_hash)).toBe(true);
    expect(await verifyPassword(OLD_PASSWORD, row.rows[0].password_hash)).toBe(false);

    const sessions = await admin.query(`SELECT id FROM user_sessions WHERE user_id = $1::uuid`, [
      userId,
    ]);
    expect(sessions.rowCount).toBe(0);

    const loginResult = await login(email, NEW_PASSWORD, '127.0.0.1', 'vitest');
    expect('token' in loginResult).toBe(true);
  });
});
