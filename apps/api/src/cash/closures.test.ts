// Tests d'intégration D6 — clôture de caisse : liste/détail, garde-fous,
// validation d'opération au-delà du plafond, procédure d'écart justifiée.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashOtpCode } from '../auth/otp.js';
import { requestContext } from '../db/context.js';
import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import {
  getClosure,
  listClosures,
  listTransfers,
  recordCashOperation,
  submitClosure,
  transferBetweenRegisters,
  validateClosure,
  validatePendingOperation,
} from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;
let agenceId: string;
let cashierId: string;
let supervisorId: string;
let registerId: string;
let register2Id: string;

async function as<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [agenceId]);
  await client.query('SELECT app_set_current_user($1)', [userId]);
  try {
    const out = await requestContext.run(client, fn);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function seedOtp(userId: string, purpose: string): Promise<void> {
  await admin.query(
    `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
     VALUES ($1::uuid, $2, $3, now() + interval '5 minutes')`,
    [userId, purpose, hashOtpCode('000000')]
  );
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' });
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  agenceId = await createStructureRow(admin, 'Agence Caisse', 'agence', undefined, 'Dakar');
  cashierId = await createUser(admin, 'cash-d6@test.test', 'hash', agenceId);
  supervisorId = await createUser(admin, 'sup-d6@test.test', 'hash', agenceId);
  const r = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (structure_id, type, name, op_cap, status)
     VALUES ($1, 'agence', 'Caisse D6', 1000, 'ouverte') RETURNING id`,
    [agenceId]
  );
  registerId = r.rows[0].id;
  const r2 = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (structure_id, type, name, op_cap, status)
     VALUES ($1, 'agence', 'Caisse D6 bis', 0, 'ouverte') RETURNING id`,
    [agenceId]
  );
  register2Id = r2.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await resetBusinessData(admin);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('Caisse D6 — clôture, plafond, transferts', () => {
  it('opération au-delà du plafond : attente, auteur refusé, 2ᵉ personne + OTP validée', async () => {
    if (!reachable) return;
    const op = await as(cashierId, () =>
      recordCashOperation({
        registerId,
        type: 'encaissement',
        category: 'autre',
        amount: 5000,
        requestedBy: cashierId,
      })
    );
    expect(op.requiresSecondValidation).toBe(true);

    // La clôture est refusée tant qu'une opération attend sa validation.
    await expect(
      as(cashierId, () =>
        submitClosure({
          registerId,
          counts: [{ denomination: 1000, quantity: 1 }],
          requestedBy: cashierId,
        })
      )
    ).rejects.toThrow(/attendent leur validation/);

    await seedOtp(cashierId, 'operation_caisse');
    await expect(
      as(cashierId, () =>
        validatePendingOperation({
          operationId: op.id,
          counterpartUser: cashierId,
          otpCode: '000000',
        })
      )
    ).rejects.toThrow(/distincte/);

    await seedOtp(supervisorId, 'operation_caisse');
    const done = await as(supervisorId, () =>
      validatePendingOperation({
        operationId: op.id,
        counterpartUser: supervisorId,
        otpCode: '000000',
      })
    );
    expect(done.status).toBe('validee');
    expect(done.receiptNo).toMatch(/^\d{6}$/);
  });

  it('clôture avec écart : liste, détail, validation justifiée par le superviseur', async () => {
    if (!reachable) return;
    const res = await as(cashierId, () =>
      submitClosure({
        registerId,
        counts: [
          { denomination: 5000, quantity: 1 },
          { denomination: 500, quantity: 3 },
        ],
        requestedBy: cashierId,
      })
    );
    expect(res.countedBalance).toBe(6500);
    expect(res.theoreticalBalance).toBe(5000);
    expect(res.discrepancy).toBe(1500);
    expect(res.requiresSupervisor).toBe(true);

    const list = (await as(cashierId, () => listClosures({ registerId }))) as {
      id: string;
      procedureStatus: string;
      registerName: string;
    }[];
    expect(list).toHaveLength(1);
    expect(list[0].procedureStatus).toBe('ouverte');
    expect(list[0].registerName).toBe('Caisse D6');
    const none = await as(cashierId, () => listClosures({ registerId: register2Id }));
    expect(none).toHaveLength(0);
    const future = await as(cashierId, () => listClosures({ from: '2999-01-01' }));
    expect(future).toHaveLength(0);

    const detail = (await as(cashierId, () => getClosure(res.id))) as {
      counts: { denomination: number; quantity: number }[];
    };
    expect(detail.counts).toHaveLength(2);

    await expect(
      as(cashierId, () => validateClosure(res.id, cashierId, '000000', 'x'))
    ).rejects.toThrow(/Séparation des tâches/);
    await expect(
      as(supervisorId, () => validateClosure(res.id, supervisorId, '', 'Excédent retrouvé'))
    ).rejects.toThrow(/otpCode/);

    await seedOtp(supervisorId, 'cloture_caisse');
    const ok = await as(supervisorId, () =>
      validateClosure(res.id, supervisorId, '000000', 'Excédent : versement client non saisi')
    );
    expect(ok.status).toBe('validee');
    const proc = await admin.query<{ procedure_status: string; justification: string }>(
      `SELECT procedure_status, justification FROM discrepancy_procedures WHERE closure_id = $1`,
      [res.id]
    );
    expect(proc.rows[0].procedure_status).toBe('regularisee');
    expect(proc.rows[0].justification).toMatch(/versement client/);
  });

  it('refuse un comptage invalide ; transfert listé', async () => {
    if (!reachable) return;
    await expect(
      as(cashierId, () =>
        submitClosure({
          registerId: register2Id,
          counts: [{ denomination: 1000, quantity: -2 }],
          requestedBy: cashierId,
        })
      )
    ).rejects.toThrow(/Comptage invalide/);

    const t = await as(cashierId, () =>
      transferBetweenRegisters({
        fromRegister: registerId,
        toRegister: register2Id,
        amount: 100,
        requestedBy: cashierId,
        transportRef: 'CONVOI-1',
      })
    );
    const list = (await as(cashierId, () => listTransfers())) as { id: string }[];
    expect(list.some(x => x.id === t.id)).toBe(true);
  });
});
