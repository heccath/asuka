// Tests d'intégration Imports de migration initiale (SP17 — US-P-09/10,
// integrations.md §6 « contrôle qualité ligne à ligne »).
// S'exécutent sur la base locale asuka.
// Scénario : tenant TESTIM, structure siège, utilisateur opérateur.
// Vérifie :
//  1. parseCsv : en-têtes, délimiteurs ; et ,, guillemets échappés ;
//  2. importClients : CSV valide → 'termine', clients créés (prospect, KYC à
//     valider), job tracé ;
//  3. ligne invalide (téléphone) → 'partiel' : la ligne est listée dans
//     import_errors, seules les lignes valides sont importées ;
//  4. aucune ligne valide → 'echec', rien d'importé ;
//  5. getImportDetail : rapport + erreurs ligne par ligne.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';

import { getImportDetail, importClients, listImports, parseCsv } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let structureId: string;
let userId: string;

/** Exécute fn dans une transaction type middleware (tenant + structure + user). */
async function asRequest(
  ctx: { tenantId: string; structureId: string; userId: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
  await client.query('SELECT app_set_current_structure($1)', [ctx.structureId]);
  await client.query('SELECT app_set_current_user($1)', [ctx.userId]);
  try {
    await requestContext.run(client, fn);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function cleanupTenant(id: string): Promise<void> {
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [id]);
  // import_errors cascade via import_jobs.
  await admin.query(`DELETE FROM import_jobs WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM clients WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM users WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM structures WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [id]);
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTIM'");
  if (stale.rows[0]) {
    await cleanupTenant(stale.rows[0].id);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTIM', 'Tenant Imports', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone)
     VALUES ($1, 'siege', 'Siège Imports', 'Dakar') RETURNING id`,
    [tenantId]
  );
  structureId = s.rows[0].id;
  const u = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'import@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, structureId]
  );
  userId = u.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await cleanupTenant(tenantId);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('imports de migration initiale (SP17)', () => {
  it.skipIf(!reachable)('parse un CSV avec en-têtes, ; ou ,, et guillemets', () => {
    const csvSemi = [
      'first_name;last_name;phone;email',
      'Awa;"Diop, Fatou";+221771234567;awa@test.sn',
      'Modou;Ndiaye;+221770000001;',
    ].join('\n');
    const rows = parseCsv(csvSemi);
    expect(rows).toHaveLength(2);
    expect(rows[0].rowNumber).toBe(2);
    expect(rows[0].data.last_name).toBe('Diop, Fatou'); // virgule entre guillemets préservée
    expect(rows[1].data.first_name).toBe('Modou');
    expect(rows[1].data.last_name).toBe('Ndiaye');

    const csvComma = ['first_name,last_name,phone', 'Awa,Diop,+221771234567'].join('\n');
    const rows2 = parseCsv(csvComma);
    expect(rows2).toHaveLength(1);
    expect(rows2[0].data.last_name).toBe('Diop');
  });

  it.skipIf(!reachable)('importe un CSV valide → termine (US-P-10)', async () => {
    const csv = [
      'first_name;last_name;phone;email',
      'Awa;Diop;+221771234567;awa@test.sn',
      'Modou;Ndiaye;+221770000001;modou@test.sn',
    ].join('\n');
    let result!: Awaited<ReturnType<typeof importClients>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      result = await importClients({
        filename: 'clients-valid.csv',
        content: csv,
        structureId,
        actor: userId,
      });
    });
    expect(result.status).toBe('termine');
    expect(result.totalRows).toBe(2);
    expect(result.validRows).toBe(2);
    expect(result.errorRows).toBe(0);
    expect(result.importedRows).toBe(2);

    const created = await admin.query<{ count: string }>(
      `SELECT count(*) AS count FROM clients WHERE tenant_id = $1::uuid`,
      [tenantId]
    );
    expect(Number(created.rows[0].count)).toBe(2);
  });

  it.skipIf(!reachable)('partiel : lignes invalides refusées et tracées (US-P-10)', async () => {
    const csv = [
      'first_name;last_name;phone',
      'Ok;Valide;+221770000002',
      'Bad;Phone;12345', // téléphone invalide → refusée
    ].join('\n');
    let result!: Awaited<ReturnType<typeof importClients>>;
    let jobId!: string;
    await asRequest({ tenantId, structureId, userId }, async () => {
      const r = await importClients({
        filename: 'clients-partiel.csv',
        content: csv,
        structureId,
        actor: userId,
      });
      result = r;
      jobId = r.jobId;
    });
    expect(result.status).toBe('partiel');
    expect(result.importedRows).toBe(1);
    expect(result.errorRows).toBe(1);

    const imported = await admin.query<{ phone: string }>(
      `SELECT phone FROM clients WHERE tenant_id = $1::uuid`,
      [tenantId]
    );
    expect(imported.rows.map(r => r.phone)).not.toContain('12345');

    const errs = await admin.query<{ row_number: number; message: string }>(
      `SELECT row_number, message FROM import_errors
       WHERE import_job_id = $1::uuid`,
      [jobId]
    );
    expect(errs.rows).toHaveLength(1);
    expect(errs.rows[0].row_number).toBe(3);
    expect(errs.rows[0].message).toMatch(/Téléphone invalide/);
  });

  it.skipIf(!reachable)('echec : aucune ligne valide → rien importé (US-P-10)', async () => {
    const csv = [
      'first_name;last_name;phone',
      ';Ndiaye;+221770000099', // prénom manquant → refusée
    ].join('\n');
    let result!: Awaited<ReturnType<typeof importClients>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      result = await importClients({
        filename: 'clients-echec.csv',
        content: csv,
        structureId,
        actor: userId,
      });
    });
    expect(result.status).toBe('echec');
    expect(result.importedRows).toBe(0);
    expect(result.errorRows).toBe(1);
  });

  it.skipIf(!reachable)('expose le rapport + les erreurs (US-P-10)', async () => {
    const csv = [
      'first_name;last_name;phone',
      'Ok;Valide;+221770000003',
      ';Ndiaye;+221770000099', // prénom manquant → 1 erreur tracée
    ].join('\n');
    let jobId!: string;
    await asRequest({ tenantId, structureId, userId }, async () => {
      const r = await importClients({
        filename: 'clients-detail.csv',
        content: csv,
        structureId,
        actor: userId,
      });
      jobId = r.jobId;
    });

    const list = await admin.query<{ id: string; import_type: string; status: string }>(
      `SELECT id, import_type, status FROM import_jobs WHERE tenant_id = $1::uuid ORDER BY created_at`,
      [tenantId]
    );
    expect(list.rows.length).toBeGreaterThanOrEqual(4);
    expect(list.rows[list.rows.length - 1].status).toBe('partiel');

    let detail!: Awaited<ReturnType<typeof getImportDetail>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      detail = await getImportDetail(jobId);
    });
    expect(detail.errors).toHaveLength(1);
    expect(detail.errors[0]).toMatchObject({ rowNumber: 3 });
  });

  it.skipIf(!reachable)('liste les imports du tenant (traçabilité)', async () => {
    let jobs!: unknown[];
    await asRequest({ tenantId, structureId, userId }, async () => {
      jobs = await listImports();
    });
    expect(jobs.length).toBeGreaterThanOrEqual(4);
  });
});
