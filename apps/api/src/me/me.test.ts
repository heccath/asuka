// GET /api/v1/me pour le super admin plateforme (migration 0018) :
//   - un utilisateur level 'plateforme' SANS tenant est invisible pour la RLS
//     (users.tenant_id = NULL ne matche jamais NULL = NULL) ;
//   - app_me_get (SECURITY DEFINER) doit renvoyer son profil malgré la RLS —
//     c'est la brique qui permet à l'app web d'aiguiller le super admin vers
//     la console /pf.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

describe('me — super admin plateforme (0018)', () => {
  let admin: Client;
  let appPool: Pool;
  let platformUserId: string;

  beforeAll(async () => {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
    appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)

    const created = await admin.query<{ id: string }>(
      `INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status)
       VALUES (NULL, NULL, 'plateforme', 'me-test-pf@test.test', '+221700000098', '$2b$10$placeholderplaceholderplaceholderplaceholder', 'actif')
       RETURNING id`
    );
    platformUserId = created.rows[0].id;
    const role = await admin.query<{ id: string }>(
      `SELECT id FROM roles WHERE tenant_id IS NULL AND code = 'super_admin' LIMIT 1`
    );
    await admin.query(
      `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [platformUserId, role.rows[0].id]
    );
  });

  afterAll(async () => {
    await admin.query(`DELETE FROM user_roles WHERE user_id = $1::uuid`, [platformUserId]);
    await admin.query(`DELETE FROM users WHERE id = $1::uuid`, [platformUserId]);
    await admin.end();
    await appPool.end();
  });

  it("super admin invisible pour la RLS en sélect direct (d'où app_me_get)", async () => {
    const res = await appPool.query(`SELECT id FROM users WHERE id = $1::uuid`, [platformUserId]);
    expect(res.rowCount).toBe(0);
  });

  it('app_me_get (SECURITY DEFINER) renvoie le profil malgré la RLS', async () => {
    const res = await appPool.query<{
      id: string;
      level: string;
      status: string;
      tenant_id: string | null;
      structure_id: string | null;
    }>(`SELECT id, level, status, tenant_id, structure_id FROM app_me_get($1::uuid)`, [
      platformUserId,
    ]);
    expect(res.rows[0]).toMatchObject({ level: 'plateforme', status: 'actif' });
    expect(res.rows[0].tenant_id).toBeNull();
    expect(res.rows[0].structure_id).toBeNull();
  });

  it('app_user_permissions fonctionne pour le rôle super_admin (tenant NULL)', async () => {
    const res = await appPool.query(`SELECT module, action FROM app_user_permissions($1::uuid)`, [
      platformUserId,
    ]);
    expect(res.rows.length).toBeGreaterThan(0);
  });
});
