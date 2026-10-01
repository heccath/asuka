// Tests d'intégration — réinitialisation de mot de passe (P7/E7, migration 0022) :
//   1. forgotPassword : émet un OTP purpose 'reset_password' ;
//   2. resetPassword avec un mauvais code → otp_invalid ;
//   3. resetPassword avec un mot de passe trop faible → weak_password ;
//   4. resetPassword valide : hash changé, sessions révoquées, connexion OK
//      avec le nouveau mot de passe.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import { hashOtpCode, setOtpSender, type OtpSender } from './otp.js';
import { hashPassword, verifyPassword } from './password.js';
import { forgotPassword, login, resetPassword } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';

let admin: Client;
let reachable = true;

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

  // Opérateur unique (ADR-007) : purge globale au lieu d'un tenant de test.
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);

  structureId = await createStructureRow(admin, 'Siège reset', 'siege');
  email = 'reset@asuka.test';
  userId = await createUser(admin, email, await hashPassword(OLD_PASSWORD), structureId);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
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
