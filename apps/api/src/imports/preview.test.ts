// Tests d'intégration de l'assistant d'import (D8) : aperçu sans écriture et
// import partiel qui SIGNALE chaque ligne en erreur (import_errors). Base réelle.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import { getImportDetail, importClients, previewClientsImport } from './service.js';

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
  structureId = await createStructureRow(admin, 'Siège Import', 'siege', undefined, 'Dakar');
  userId = await createUser(admin, 'import-preview@test.test', 'hash', structureId);
  await admin.query(
    `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
     VALUES ($1, 'Déjà', 'Là', '+221771110001', 'valide', 'client')`,
    [structureId]
  );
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

const CSV = [
  'first_name;last_name;phone;email',
  'Awa;Diop;+221771110002;awa@test.sn', // ligne 2 : valide
  'Modou;;+221771110003;', // ligne 3 : nom manquant
  'Fatou;Ndiaye;12;', // ligne 4 : téléphone invalide
  'Ibou;Fall;+221771110002;', // ligne 5 : doublon du fichier (ligne 2)
  'Rama;Sow;+221771110001;', // ligne 6 : déjà client en base
  'Seydou;Ba;+221771110004;', // ligne 7 : valide
].join('\n');

describe('assistant d’import (D8)', () => {
  it.skipIf(!reachable)(
    'l’aperçu liste colonnes, lignes valides et erreurs sans rien écrire',
    async () => {
      const preview = await asRequest(() => previewClientsImport(CSV));
      expect(preview.totalRows).toBe(6);
      expect(preview.validRows).toBe(2);
      expect(preview.errorRows).toBe(4);
      expect(preview.missingColumns).toEqual([]);
      expect(preview.columns).toEqual(['first_name', 'last_name', 'phone', 'email']);
      expect(preview.errors.map(e => e.row)).toEqual([3, 4, 5, 6]);
      expect(preview.errors.find(e => e.row === 5)?.message).toMatch(/doublon.*ligne 2/);
      expect(preview.errors.find(e => e.row === 6)?.message).toMatch(/déjà utilisé/);
      const count = await admin.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE deleted_at IS NULL`
      );
      expect(count.rows[0].n).toBe(1); // rien n'a été écrit
      const jobs = await admin.query<{ n: number }>(`SELECT count(*)::int AS n FROM import_jobs`);
      expect(jobs.rows[0].n).toBe(0);
    }
  );

  it.skipIf(!reachable)('signale les colonnes obligatoires absentes', async () => {
    const preview = await asRequest(() =>
      previewClientsImport('first_name;email\nAwa;awa@test.sn')
    );
    expect(preview.missingColumns).toEqual(['last_name', 'phone']);
    expect(preview.validRows).toBe(0);
  });

  it.skipIf(!reachable)(
    'l’import partiel importe les lignes valides et trace chaque ligne en erreur',
    async () => {
      const result = await asRequest(() =>
        importClients({ filename: 'partiel.csv', content: CSV, structureId, actor: userId })
      );
      expect(result.status).toBe('partiel');
      expect(result).toMatchObject({ totalRows: 6, validRows: 2, errorRows: 4, importedRows: 2 });

      const detail = await asRequest(() => getImportDetail(result.jobId));
      const errors = detail.errors as {
        rowNumber: number;
        columnName: string | null;
        message: string;
      }[];
      expect(errors.map(e => e.rowNumber)).toEqual([3, 4, 5, 6]);
      expect(errors.find(e => e.rowNumber === 4)?.columnName).toBe('phone');
      const imported = await admin.query<{ phone: string }>(
        `SELECT phone FROM clients WHERE deleted_at IS NULL AND status = 'prospect' ORDER BY phone`
      );
      expect(imported.rows.map(r => r.phone)).toEqual(['+221771110002', '+221771110004']);
    }
  );
});
