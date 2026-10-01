// Tests d'intégration du scopage par structure (SP2 — migration 0005).
// S'exécutent sur la base locale asuka (comme db.test.ts / auth.test.ts).
//
// Opérateur unique (ADR-007) : il n'y a plus qu'un `operator`. Le test vérifie
// que le scopage par STRUCTURE (agence) fonctionne toujours, qui est le
// besoin métier réel — et non l'isolation entre opérateurs, disparue.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asOperator, operatorId, resetBusinessData } from './operator-fixtures.js';

// Convention du dépôt : DATABASE_URL = rôle admin (fixtures), APP_DATABASE_URL
// = rôle applicatif asuka_app (RLS active, c'est celui qui doit être testé).
const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let app: Client;
let reachable = true;

let siegeId: string;
let agenceAId: string;
let agenceBId: string;
let clientAId: string;
let clientBId: string;
let userAId: string;
let userBId: string;

/** Contexte applicative : plus de session tenant, seulement structure + user. */
async function asCtx(
  client: Client,
  ctx: { structureId?: string; userId?: string },
  fn: () => Promise<void>
): Promise<void> {
  await asOperator(client, ctx, fn);
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL, options: '-c timezone=UTC' });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  app = new Client({ connectionString: APP_URL, options: '-c timezone=UTC' });
  await app.connect();

  // L'opérateur existe (migration 0052) ; on repart d'une base propre.
  await operatorId(admin);
  await resetBusinessData(admin);

  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (type, name) VALUES ('siege', 'Siège E') RETURNING id`
  );
  siegeId = s.rows[0].id;
  const a = await admin.query<{ id: string }>(
    `INSERT INTO structures (parent_id, type, name) VALUES ($1, 'agence', 'Agence A') RETURNING id`,
    [siegeId]
  );
  agenceAId = a.rows[0].id;
  const b = await admin.query<{ id: string }>(
    `INSERT INTO structures (parent_id, type, name) VALUES ($1, 'agence', 'Agence B') RETURNING id`,
    [siegeId]
  );
  agenceBId = b.rows[0].id;

  const ca = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, last_name) VALUES ($1, 'Client A') RETURNING id`,
    [agenceAId]
  );
  clientAId = ca.rows[0].id;
  const cb = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, last_name) VALUES ($1, 'Client B') RETURNING id`,
    [agenceBId]
  );
  clientBId = cb.rows[0].id;

  const ua = await admin.query<{ id: string }>(
    `INSERT INTO users (structure_id, level, email, password_hash, status)
     VALUES ($1, 'operateur', 'a@teste.test', 'hash', 'actif') RETURNING id`,
    [agenceAId]
  );
  userAId = ua.rows[0].id;
  const ub = await admin.query<{ id: string }>(
    `INSERT INTO users (structure_id, level, email, password_hash, status)
     VALUES ($1, 'operateur', 'b@teste.test', 'hash', 'actif') RETURNING id`,
    [agenceBId]
  );
  userBId = ub.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await resetBusinessData(admin);
  } finally {
    await admin.end();
    await app.end();
  }
});

describe('Scopage par structure (migration 0005)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('l’agence A ne voit que les clients de son agence', async () => {
    if (!reachable) return;
    await asCtx(app, { structureId: agenceAId }, async () => {
      const res = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name IN ('Client A', 'Client B')`
      );
      expect(res.rows[0].n).toBe(1);
      const onlyA = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name = 'Client A'`
      );
      expect(onlyA.rows[0].n).toBe(1);
    });
  });

  it('l’agence B ne voit que ses propres clients', async () => {
    if (!reachable) return;
    await asCtx(app, { structureId: agenceBId }, async () => {
      const res = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name = 'Client B'`
      );
      expect(res.rows[0].n).toBe(1);
      const a = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name = 'Client A'`
      );
      expect(a.rows[0].n).toBe(0);
    });
  });

  it('le siège (racine) voit toutes les agences (sous-arbre transitif)', async () => {
    if (!reachable) return;
    await asCtx(app, { structureId: siegeId }, async () => {
      const res = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name IN ('Client A', 'Client B')`
      );
      expect(res.rows[0].n).toBe(2);
    });
  });

  it('sans structure posée : l’opérateur voit tous ses clients', async () => {
    if (!reachable) return;
    await asCtx(app, {}, async () => {
      const res = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name IN ('Client A', 'Client B')`
      );
      expect(res.rows[0].n).toBe(2);
    });
  });

  it('écriture dans une autre structure refusée (WITH CHECK)', async () => {
    if (!reachable) return;
    await expect(
      asCtx(app, { structureId: agenceAId }, async () => {
        await app.query(`INSERT INTO clients (structure_id, last_name) VALUES ($1, 'Intrus B')`, [
          agenceBId,
        ]);
      })
    ).rejects.toThrow();
  });

  it('les utilisateurs sont scopés par structure', async () => {
    if (!reachable) return;
    await asCtx(app, { structureId: agenceAId }, async () => {
      const mine = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM users WHERE id = $1`,
        [userAId]
      );
      expect(mine.rows[0].n).toBe(1);
      const other = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM users WHERE id = $1`,
        [userBId]
      );
      expect(other.rows[0].n).toBe(0);
    });
  });
});

describe('RLS des tables enfants (migration 0005)', () => {
  it('un document est visible depuis la structure de son client, invisible ailleurs', async () => {
    if (!reachable) return;
    // Un document rattaché au client A (agence A), un autre au client B
    // (agence B) : le RLS structure doit les cloisonner.
    await admin.query(
      `INSERT INTO client_documents (client_id, document_type, storage_ref) VALUES ($1, 'cni', 's3/doc-a')`,
      [clientAId]
    );
    await admin.query(
      `INSERT INTO client_documents (client_id, document_type, storage_ref) VALUES ($1, 'cni', 's3/doc-b')`,
      [clientBId]
    );
    await asCtx(app, { structureId: agenceAId }, async () => {
      const res = await app.query<{ n: number }>(`SELECT count(*)::int AS n FROM client_documents`);
      expect(res.rows[0].n).toBe(1); // seul le document du client A
    });
    await asCtx(app, { structureId: agenceBId }, async () => {
      const res = await app.query<{ n: number }>(`SELECT count(*)::int AS n FROM client_documents`);
      expect(res.rows[0].n).toBe(1); // seul le document du client B
    });
  });

  it('rattacher un document à un client d’une autre structure est refusé (WITH CHECK)', async () => {
    if (!reachable) return;
    await expect(
      asCtx(app, { structureId: agenceAId }, async () => {
        await app.query(
          `INSERT INTO client_documents (client_id, document_type, storage_ref) VALUES ($1, 'cni', 's3/intrus')`,
          [clientBId]
        );
      })
    ).rejects.toThrow();
  });
});
