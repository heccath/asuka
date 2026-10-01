// Tests d'intégration du socle données (SP1-T5) — s'exécutent sur la base
// locale asuka (DATABASE_URL). Ignorés automatiquement si la base est
// injoignable (ex. CI sans PostgreSQL).
//
// Deux connexions :
//  - admin   : postgres (superuser — le RLS ne s'applique pas, sert de contrôle) ;
//  - asuka_app : rôle applicatif SANS BYPASSRLS (le RLS s'applique — sujet du test).
//
// ⚠️ Opérateur UNIQUE (ADR-007) : il n'y a plus d'isolation entre opérateurs.
// Ce fichier vérifie donc l'isolation entre STRUCTURES (agences d'un même
// opérateur) — le besoin métier réel, et le périmètre de la RLS depuis la
// migration 0057. Les tests « tenant A ne voit pas le tenant B » ont été
// supprimés : leur prémisse n'existe plus.
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { pool } from './client.js';
import { asOperator, operatorId, resetBusinessData } from './operator-fixtures.js';
import * as schema from './schema.js';
import { clients } from './schema.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appClient: Client;
let siegeId: string;
let agenceAId: string;
let agenceBId: string;
let reachable = true;

/** Contexte applicatif : transaction + structure courante (plus de tenant). */
async function asStructure(
  client: Client,
  structureId: string,
  fn: () => Promise<void>
): Promise<void> {
  await asOperator(client, { structureId }, fn);
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL, options: '-c timezone=UTC' });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appClient = new Client({ connectionString: APP_URL, options: '-c timezone=UTC' });
  await appClient.connect();

  // Purge des données métier (audit_log est en écriture seule — 0006).
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);

  // Siège + deux agences sœurs : même opérateur, isolation par structure.
  const s0 = await admin.query<{ id: string }>(
    `INSERT INTO structures (type, name) VALUES ('siege', 'Siège DB') RETURNING id`
  );
  siegeId = s0.rows[0].id;
  const s1 = await admin.query<{ id: string }>(
    `INSERT INTO structures (parent_id, type, name) VALUES ($1, 'agence', 'Agence A') RETURNING id`,
    [siegeId]
  );
  agenceAId = s1.rows[0].id;
  const s2 = await admin.query<{ id: string }>(
    `INSERT INTO structures (parent_id, type, name) VALUES ($1, 'agence', 'Agence B') RETURNING id`,
    [siegeId]
  );
  agenceBId = s2.rows[0].id;

  await admin.query(`INSERT INTO clients (structure_id, last_name) VALUES ($1, 'Client B')`, [
    agenceBId,
  ]);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await resetBusinessData(admin);
  } finally {
    await admin.end();
    await appClient.end();
  }
});

it('la base de test est disponible (échec visible si PostgreSQL absent)', () => {
  expect(reachable).toBe(true);
});

describe('Connexion Drizzle (base asuka)', () => {
  it('requête typée dans une transaction scopée à la structure', async () => {
    if (!reachable) return;
    // Même patron que le middleware : transaction + app_set_current_structure,
    // Db Drizzle liée à CETTE connexion (getDb() fait pareil côté requête HTTP).
    const client = await pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT app_set_current_structure($1)', [agenceAId]);
    const scoped = drizzle(client, { schema });
    const rows = await scoped.select().from(clients);
    await client.query('ROLLBACK');
    client.release();
    // L'agence A ne voit que ses propres clients (celui de B est invisible).
    expect(rows.every(c => c.structureId === agenceAId)).toBe(true);
  });
});

describe('Isolation par structure (RLS — rôle asuka_app)', () => {
  it('sans structure définie : le scopage est levé (routes publiques)', async () => {
    if (!reachable) return;
    // Depuis la migration 0057, la policy structure est :
    //   app_current_structure() IS NULL OR structure_id = ANY(...)
    // Une session SANS structure n'est donc PAS restreinte : c'est
    // délibéré, pour les routes publiques et les scripts d'administration
    // (login, rapport global). Les endpoints qui exigent un contexte
    // vérifient eux-mêmes la présence d'une structure côté API.
    // (L'ancien garde-fou SQL `app_require_tenant()` a été supprimé en 0052.)
    const res = await appClient.query<{ n: number }>('SELECT count(*)::int AS n FROM clients');
    expect(res.rows[0].n).toBe(1);
  });

  it("l'agence A ne voit pas les clients de l'agence B (lecture)", async () => {
    if (!reachable) return;
    await asStructure(appClient, agenceAId, async () => {
      const res = await appClient.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name = 'Client B'`
      );
      expect(res.rows[0].n).toBe(0);
    });
  });

  it("l'agence B voit son propre client", async () => {
    if (!reachable) return;
    await asStructure(appClient, agenceBId, async () => {
      const res = await appClient.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name = 'Client B'`
      );
      expect(res.rows[0].n).toBe(1);
    });
  });

  it('écriture dans une autre structure refusée (WITH CHECK)', async () => {
    if (!reachable) return;
    await expect(
      asStructure(appClient, agenceAId, async () => {
        // Rattachement à une structure absente de la session courante.
        await appClient.query(
          `INSERT INTO clients (structure_id, last_name) VALUES ($1, 'Intrus')`,
          [agenceBId]
        );
      })
    ).rejects.toThrow();
  });
});
