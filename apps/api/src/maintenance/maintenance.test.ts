// Entretien périodique : purge des OTP et sessions clientes anciens, sans toucher
// aux enregistrements récents (fenêtre de tentatives, sessions actives, traces
// de moins de 90 jours).
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createStructureRow, operatorId, resetBusinessData } from '../db/operator-fixtures.js';

import { runMaintenance } from './maintenance.service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';

let admin: Client;
let reachable = true;
let clientId: string;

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
  const structureId = await createStructureRow(admin, 'Siège MT', 'siege');
  const c = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, last_name, phone, status)
     VALUES ($1, 'Fall', '+221770000036', 'client') RETURNING id`,
    [structureId]
  );
  clientId = c.rows[0].id;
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

describe('entretien périodique (A5)', () => {
  it.skipIf(!reachable)('purge les OTP de plus de 24 h et garde les récents', async () => {
    await admin.query(`DELETE FROM client_otps WHERE client_id = $1::uuid`, [clientId]);
    await admin.query(
      `INSERT INTO client_otps (client_id, purpose, code_hash, expires_at, created_at)
       VALUES ($1::uuid, 'client_login', 'x', now() - interval '25 hours', now() - interval '25 hours'),
              ($1::uuid, 'client_login', 'x', now() + interval '4 minutes', now() - interval '1 minute')`,
      [clientId]
    );
    const result = await runMaintenance();
    expect(result.ran).toBe(true);
    expect(result.otpsDeleted).toBe(1);
    const left = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM client_otps WHERE client_id = $1::uuid`,
      [clientId]
    );
    expect(left.rows[0].n).toBe(1);
  });

  it.skipIf(!reachable)(
    'purge les sessions échues ou révoquées depuis plus de 90 jours',
    async () => {
      await admin.query(`DELETE FROM client_sessions WHERE client_id = $1::uuid`, [clientId]);
      await admin.query(
        `INSERT INTO client_sessions (client_id, expires_at, revoked_at) VALUES
         ($1::uuid, now() - interval '100 days', NULL),                       -- échue ancienne
         ($1::uuid, now() + interval '1 hour', now() - interval '95 days'),   -- révoquée ancienne
         ($1::uuid, now() - interval '10 days', NULL),                        -- échue récente (trace)
         ($1::uuid, now() + interval '1 hour', NULL)                          -- active`,
        [clientId]
      );
      const result = await runMaintenance();
      expect(result.sessionsDeleted).toBe(2);
      const left = await admin.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM client_sessions WHERE client_id = $1::uuid`,
        [clientId]
      );
      expect(left.rows[0].n).toBe(2);
    }
  );

  it.skipIf(!reachable)('une seule instance à la fois (verrou consultatif)', async () => {
    const holder = new Client({ connectionString: ADMIN_URL });
    await holder.connect();
    try {
      await holder.query(`SELECT pg_advisory_lock(7315020001)`);
      const result = await runMaintenance();
      expect(result).toEqual({ ran: false, otpsDeleted: 0, sessionsDeleted: 0 });
    } finally {
      await holder.query(`SELECT pg_advisory_unlock(7315020001)`);
      await holder.end();
    }
    await expect(runMaintenance()).resolves.toMatchObject({ ran: true });
  });
});
