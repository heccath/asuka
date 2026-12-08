// Réactivation des échéances après un moratoire (défaut D1) : une échéance suspendue
// dont la grâce est dépassée redevient « à venir », avec sa date reportée ; une
// échéance dont la grâce court encore reste suspendue ; l'opération est idempotente.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';
import { createRule } from '../rules/rules.service.js';

import { reactivateExpiredMoratoria } from './moratorium.js';
import { requestRescheduling } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';

let admin: Client;
let reachable = true;
let contractId: string;
let scheduleId: string;
let userId: string;

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL, options: '-c timezone=UTC' });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  const structureId = await createStructureRow(admin, 'Siège MO', 'siege');
  userId = await createUser(admin, 'mora@test.test', 'hash', structureId);
  const c = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, last_name, phone, status)
     VALUES ($1, 'Mora', '+221770000046', 'client') RETURNING id`,
    [structureId]
  );
  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type) VALUES ($1, 'Crédit test moratoire', 'credit_individuel')
     RETURNING id`,
    [`MORA-${Date.now()}`]
  );
  const k = await admin.query<{ id: string }>(
    `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, amount)
     VALUES ($1, $2, $3, $4, 'credit', 100000) RETURNING id`,
    [c.rows[0].id, p.rows[0].id, structureId, `CT-MORA-${Date.now()}`]
  );
  contractId = k.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO loan_schedules (contract_id) VALUES ($1::uuid) RETURNING id`,
    [contractId]
  );
  scheduleId = s.rows[0].id;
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

describe('réactivation des échéances après moratoire (D1)', () => {
  it.skipIf(!reachable)(
    'réactive l’échéance dont la grâce est passée, pas celle dont la grâce court encore',
    async () => {
      await admin.query(
        `INSERT INTO installments (schedule_id, due_date, total, status, grace_until) VALUES
           ($1::uuid, '2026-01-10', 5000, 'suspendue', '2026-03-10'),
           ($1::uuid, '2026-02-10', 5000, 'suspendue', '2026-12-31')`,
        [scheduleId]
      );
      const result = await reactivateExpiredMoratoria(new Date('2026-11-22T00:00:00Z'));
      expect(result.reactivated).toBe(1);

      const rows = await admin.query<{
        due_date: string;
        status: string;
        grace_until: string | null;
      }>(
        `SELECT due_date::text AS due_date, status::text AS status, grace_until::text AS grace_until FROM installments
          WHERE schedule_id = $1::uuid ORDER BY grace_until NULLS LAST`,
        [scheduleId]
      );
      const reactivated = rows.rows.find(r => r.grace_until === null);
      expect(reactivated?.status).toBe('a_venir');
      expect(reactivated!.due_date).toBe('2026-03-10');
      const stillSuspended = rows.rows.find(r => r.grace_until !== null);
      expect(stillSuspended?.status).toBe('suspendue');
    }
  );

  it.skipIf(!reachable)('est idempotente : un second passage ne réactive plus rien', async () => {
    const again = await reactivateExpiredMoratoria(new Date('2026-11-22T00:00:00Z'));
    expect(again.reactivated).toBe(0);
  });

  // D7 (phase 5) : credit.reechelonnements_max était figé à 1 (en dur) —
  // une règle active à 0 doit désormais refuser même la première demande.
  it.skipIf(!reachable)(
    'credit.reechelonnements_max à 0 refuse même le premier rééchelonnement',
    async () => {
      await createRule(userId, {
        key: 'credit.reechelonnements_max',
        scopeType: 'global',
        value: { max: 0 },
        status: 'actif',
      });
      await expect(
        requestRescheduling({ contractId, requestedBy: userId, downPayment: 0, months: 3 })
      ).rejects.toMatchObject({ code: 'max_rescheduling' });
    }
  );
});
