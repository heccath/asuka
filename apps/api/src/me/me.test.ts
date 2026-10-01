// GET /api/v1/me pour un administrateur SANS structure (migration 0018) :
//   - un utilisateur `structure_id IS NULL` est invisible à une session
//     scopée sur une structure (la policy structure exige un rattachement) ;
//   - app_me_get (SECURITY DEFINER) doit renvoyer son profil malgré la RLS.
//
// ⚠️ Opérateur unique (ADR-007) : plus de niveau « plateforme » ni de
// console /pf. Le super admin de l'opérateur peut n'avoir aucune structure
// (périmètre global) — c'est le cas testé ici.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ensureRootRoles, operatorId, resetBusinessData } from '../db/operator-fixtures.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

describe('me — super admin sans structure (0018)', () => {
  let admin: Client;
  let appPool: Pool;
  let adminUserId: string;
  let siegeId: string;

  beforeAll(async () => {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
    appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)

    await operatorId(admin);
    const rootRoles = await ensureRootRoles(admin);
    await resetBusinessData(admin);

    const s = await admin.query<{ id: string }>(
      `INSERT INTO structures (type, name) VALUES ('siege', 'Siège me') RETURNING id`
    );
    siegeId = s.rows[0].id;

    const created = await admin.query<{ id: string }>(
      `INSERT INTO users (structure_id, level, email, phone, password_hash, status)
       VALUES (NULL, 'operateur', 'me-test@test.test', '+221700000098', '$2b$10$placeholderplaceholderplaceholderplaceholder', 'actif')
       RETURNING id`
    );
    adminUserId = created.rows[0].id;
    await admin.query(
      `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [adminUserId, rootRoles.superAdmin]
    );
  });

  afterAll(async () => {
    if (!admin) return;
    try {
      await resetBusinessData(admin);
    } finally {
      await admin.end();
      await appPool.end();
    }
  });

  it('un compte sans structure est invisible depuis une session scopée', async () => {
    const client = await appPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT app_set_current_structure($1)', [siegeId]);
      const res = await client.query(`SELECT id FROM users WHERE id = $1::uuid`, [adminUserId]);
      await client.query('ROLLBACK');
      expect(res.rowCount).toBe(0);
    } finally {
      client.release();
    }
  });

  it('app_me_get (SECURITY DEFINER) renvoie le profil malgré la RLS', async () => {
    const res = await appPool.query<{
      id: string;
      level: string;
      status: string;
      structure_id: string | null;
    }>(`SELECT id, level, status, structure_id FROM app_me_get($1::uuid)`, [adminUserId]);
    expect(res.rows[0]).toMatchObject({ level: 'operateur', status: 'actif' });
    expect(res.rows[0].structure_id).toBeNull();
  });

  it("app_me_get n'expose plus de colonnes tenant (ADR-007)", async () => {
    const res = await appPool.query<Record<string, unknown>>(`SELECT * FROM app_me_get($1::uuid)`, [
      adminUserId,
    ]);
    const columns = Object.keys(res.fields);
    expect(columns.some(c => c.startsWith('tenant'))).toBe(false);
  });

  it("l'enum du statut de l'opérateur ne s'appelle plus tenant_status (0062)", async () => {
    const res = await appPool.query<{ udt_name: string }>(
      `SELECT udt_name FROM information_schema.columns
        WHERE table_name = 'operator' AND column_name = 'status'`
    );
    expect(res.rows[0]?.udt_name).toBe('operator_status');
  });

  it('app_user_permissions agrège les permissions du super_admin', async () => {
    // Le rôle est celui du seed 0007 (matrice RBAC de l'opérateur) : le test
    // ne doit pas créer un rôle vide, sinon il ne vérifierait rien.
    const res = await appPool.query<{ module: string; action: string }>(
      `SELECT module, action FROM app_user_permissions($1::uuid) ORDER BY module, action`,
      [adminUserId]
    );
    expect(res.rows.length).toBeGreaterThan(0);
    // Le menu ne s'affiche que si `lire` est présent sur les modules clés.
    const modules = new Set(res.rows.map(r => r.module));
    for (const m of ['tableau_de_bord', 'clients', 'credits', 'comptabilite']) {
      expect(modules.has(m)).toBe(true);
    }
  });
});
