// Tests d'intégration Reporting (D8) — rapports programmés, exécutions
// archivées, export CSV, rapports réglementaire et social. Base réelle.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import {
  createReportDefinition,
  deleteReportDefinition,
  getRunSnapshot,
  listReportDefinitions,
  listReportRuns,
  nextReportRun,
  regulatoryReport,
  reportToCsv,
  runDueReports,
  runReport,
  socialReport,
} from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;
let structureId: string;
let userId: string;

async function asRequest<T>(fn: () => Promise<T>): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [structureId]);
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
  structureId = await createStructureRow(admin, 'Siège Reporting', 'siege', undefined, 'Dakar');
  userId = await createUser(admin, 'reporting@test.test', 'hash', structureId);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('reporting (D8)', () => {
  it('calcule la prochaine échéance par périodicité', () => {
    const from = new Date('2030-01-31T00:00:00Z');
    expect(nextReportRun('quotidien', from)?.toISOString()).toBe('2030-02-01T00:00:00.000Z');
    expect(nextReportRun('hebdomadaire', from)?.toISOString()).toBe('2030-02-07T00:00:00.000Z');
    expect(nextReportRun('a_la_demande', from)).toBeNull();
  });

  it.skipIf(!reachable)(
    'crée, exécute, archive, re-télécharge puis supprime une définition',
    async () => {
      const created = await asRequest(() =>
        createReportDefinition({
          name: 'Social hebdo',
          type: 'social',
          periodicity: 'hebdomadaire',
        })
      );
      const defs = await asRequest(() => listReportDefinitions());
      const def = defs.find(d => d.id === created.id)!;
      expect(def.nextRunAt).not.toBeNull();

      const run = await asRequest(() => runReport(created.id, userId));
      expect(run.type).toBe('social');
      const csv = reportToCsv(run.data);
      expect(csv.startsWith('cle;valeur')).toBe(true);
      expect(csv).toContain('reach.activeClients');

      const runs = await asRequest(() => listReportRuns(created.id));
      expect(runs).toHaveLength(1);
      const snap = await asRequest(() => getRunSnapshot(runs[0].id));
      // jsonb réordonne les clés : même contenu, ordre des lignes indifférent.
      expect(reportToCsv(snap.data).split('\n').sort()).toEqual(csv.split('\n').sort());
      expect(snap.fileRef).toMatch(/^social-/);

      await asRequest(() => deleteReportDefinition(created.id));
      await expect(asRequest(() => runReport(created.id, userId))).rejects.toMatchObject({
        status: 404,
      });
    }
  );

  it.skipIf(!reachable)('refuse une périodicité ou un format invalide (400)', async () => {
    await expect(
      asRequest(() => createReportDefinition({ name: 'x', type: 'kpi', periodicity: 'annuel' }))
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      asRequest(() => createReportDefinition({ name: 'x', type: 'kpi', format: 'pdf' }))
    ).rejects.toMatchObject({ status: 400 });
  });

  it.skipIf(!reachable)('suppression / archive d’un id inconnu → 404', async () => {
    const unknown = '00000000-0000-0000-0000-000000000000';
    await expect(asRequest(() => deleteReportDefinition(unknown))).rejects.toMatchObject({
      status: 404,
    });
    await expect(asRequest(() => getRunSnapshot(unknown))).rejects.toMatchObject({ status: 404 });
  });

  it.skipIf(!reachable)(
    'le planificateur exécute les rapports échus et avance l’échéance',
    async () => {
      const due = await asRequest(() =>
        createReportDefinition({
          name: 'Quotidien LCB-FT',
          type: 'reglementaire',
          periodicity: 'quotidien',
        })
      );
      const manual = await asRequest(() =>
        createReportDefinition({ name: 'À la demande', type: 'kpi', periodicity: 'a_la_demande' })
      );
      await admin.query(
        `UPDATE report_definitions SET next_run_at = now() - interval '1 hour' WHERE id = $1`,
        [due.id]
      );
      const out = await asRequest(() => runDueReports(new Date()));
      expect(out.map(o => o.definitionId)).toContain(due.id);
      expect(out.map(o => o.definitionId)).not.toContain(manual.id);
      const after = await admin.query<{ next_run_at: Date }>(
        `SELECT next_run_at FROM report_definitions WHERE id = $1`,
        [due.id]
      );
      expect(after.rows[0].next_run_at.getTime()).toBeGreaterThan(Date.now());
      // Idempotent : plus rien d'échu.
      expect(await asRequest(() => runDueReports(new Date()))).toHaveLength(0);
    }
  );

  it.skipIf(!reachable)('les rapports réglementaire et social comptent les données', async () => {
    await admin.query(
      `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status, aml_status)
       VALUES ($1, 'A', 'Gele', '+221770100001', 'valide', 'client', 'gel'),
              ($1, 'B', 'Actif', '+221770100002', 'valide', 'client', 'ok')`,
      [structureId]
    );
    const reg = await asRequest(() => regulatoryReport());
    expect(reg.frozenClients).toBe(1);
    const social = await asRequest(() => socialReport());
    expect(social.reach.activeClients).toBe(2);
    expect(social.reach.kycValidated).toBe(2);
  });
});
