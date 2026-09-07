/* eslint-disable no-console */
// Script rapide : crée un opérateur avec tous les profils disponibles
// Usage :
//   yarn workspace @repo/api create:operator -- --code TEST1 --name "IMF Test" --email admin@test.imf --password "Test1234!" --firstName Jean --lastName Dupont
//   yarn workspace @repo/api create:operator -- --code TEST1 --name "IMF Test" // valeurs par défaut pour le reste
// Le tenant est créé en 'essai' avec siège + 9 profils clonés + produits MCI/EPN/TON + admin super_admin.

import { Client, Pool } from 'pg';

import { hashPassword } from '../auth/password.js';
import { requestContext } from '../db/context.js';
import { createTenant, createTenantUser } from '../platform/onboarding.js';

const ADMIN_URL =
  process.env.ADMIN_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

function arg(name: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx !== -1 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--'))
    return process.argv[idx + 1];
  return fallback;
}

function need(name: string, value: string | undefined): string {
  if (!value || !value.trim()) {
    console.error(`Argument --${name} requis (ou valeur par défaut manquante)`);
    process.exit(1);
  }
  return value.trim();
}

async function asPlatform(pool: Pool, userId: string, fn: () => Promise<void>): Promise<void> {
  const client = await pool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_user($1)', [userId]);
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

async function main(): Promise<void> {
  const code = need('code', arg('code', `OP${Date.now().toString().slice(-6)}`));
  const name = need('name', arg('name', `IMF ${code}`));
  const country = arg('country', 'SN')!;
  const currency = arg('currency', 'XOF')!;
  const email = need('email', arg('email', `admin-${code.toLowerCase()}@test.imf`));
  const password = need('password', arg('password', 'Test1234!'));
  const firstName = arg('firstName', 'Admin')!;
  const lastName = arg('lastName', code)!;

  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  // UTC épinglé : même référence de dates que le pool applicatif (BUG-1-002).
  const appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' });

  try {
    // Super admin plateforme (seed recit-pf@test.test si absent)
    let superAdminId: string | null = null;
    const pf = await admin.query<{ id: string }>(
      `SELECT id FROM users WHERE email='recit-pf@test.test'`
    );
    if (pf.rows[0]) {
      superAdminId = pf.rows[0].id;
    } else {
      const hash = await hashPassword('Asuka2026!Recette');
      const created = await admin.query<{ id: string }>(
        `INSERT INTO users (tenant_id, structure_id, level, email, phone, first_name, last_name, password_hash, status) VALUES (NULL, NULL, 'plateforme', 'recit-pf@test.test', '+221700000099', 'Super', 'Admin', $1, 'actif') RETURNING id`,
        [hash]
      );
      superAdminId = created.rows[0].id;
      const role = await admin.query<{ id: string }>(
        `SELECT id FROM roles WHERE tenant_id IS NULL AND code='super_admin' LIMIT 1`
      );
      if (role.rows[0])
        await admin.query(
          `INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
          [superAdminId, role.rows[0].id]
        );
      console.log('Super admin plateforme créé: recit-pf@test.test / Asuka2026!Recette');
    }

    // Vérifie code déjà pris
    const exists = await admin.query<{ id: string }>(`SELECT id FROM tenants WHERE code=$1`, [
      code.toUpperCase(),
    ]);
    if (exists.rows[0]) {
      console.error(`Code déjà utilisé: ${code.toUpperCase()} (id ${exists.rows[0].id})`);
      process.exit(1);
    }

    if (!superAdminId) throw new Error('Super admin introuvable');
    console.log(`Création opérateur ${code.toUpperCase()} — ${name} (${country}/${currency})`);
    console.log(`Admin: ${email} / ${firstName} ${lastName}`);

    let created!: Awaited<ReturnType<typeof createTenant>>;
    await asPlatform(appPool, superAdminId, async () => {
      created = await createTenant(superAdminId, {
        code,
        name,
        country,
        currency,
        adminEmail: email,
        adminPassword: password,
        adminFirstName: firstName,
        adminLastName: lastName,
      });
    });

    console.log(`\n✅ Opérateur créé`);
    console.log(`   tenant_id: ${created.tenant_id}`);
    console.log(`   code: ${created.code}`);
    console.log(`   structure_id: ${created.structure_id}`);
    console.log(`   admin_user_id: ${created.admin_user_id}`);
    console.log(`   profils clonés: ${created.roles} (tous les profils disponibles)`);
    console.log(`   produits: ${created.products} (MCI/EPN/TON)`);

    // Crée un utilisateur pour chaque profil (sauf super_admin déjà créé)
    const roles = await admin.query<{ code: string; name: string }>(
      `SELECT code, name FROM roles WHERE tenant_id=$1 ORDER BY code`,
      [created.tenant_id]
    );
    console.log(`\nProfils disponibles (${roles.rows.length}):`);
    for (const r of roles.rows) console.log(`  - ${r.code.padEnd(15)} ${r.name}`);

    const usersToCreate = roles.rows.filter(r => r.code !== 'super_admin');
    if (usersToCreate.length > 0) {
      console.log(`\nCréation des utilisateurs pour chaque profil...`);
      for (const role of usersToCreate) {
        const userEmail = `${role.code}-${code.toLowerCase()}@test.imf`;
        const userFirstName = role.name.split(' ')[0] ?? role.code;
        const userLastName = role.name.split(' ').slice(1).join(' ') || 'Test';
        try {
          await asPlatform(appPool, superAdminId, async () => {
            await createTenantUser(superAdminId, created.tenant_id, {
              structureId: created.structure_id,
              email: userEmail,
              password,
              firstName: userFirstName,
              lastName: userLastName,
              roleCodes: [role.code],
            });
          });
          console.log(
            `  ✓ ${role.code.padEnd(15)} → ${userEmail} (${userFirstName} ${userLastName})`
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('déjà utilisé') || msg.includes('already')) {
            console.log(`  - ${role.code.padEnd(15)} déjà existe → ${userEmail}`);
          } else {
            console.log(`  ✗ ${role.code.padEnd(15)} échec: ${msg}`);
          }
        }
      }
    }

    // Liste finale des utilisateurs créés
    const users = await admin.query<{
      email: string;
      first_name: string;
      last_name: string;
      code: string;
    }>(
      `SELECT u.email, u.first_name, u.last_name, r.code FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.tenant_id=$1 ORDER BY r.code`,
      [created.tenant_id]
    );
    console.log(`\nUtilisateurs créés (${users.rows.length}):`);
    for (const u of users.rows)
      console.log(`  - ${u.code.padEnd(15)} ${u.email} (${u.first_name} ${u.last_name})`);

    console.log(`\nConnexion admin: ${email} / ${password} (super_admin)`);
    for (const u of users.rows.filter(u => u.code !== 'super_admin').slice(0, 3))
      console.log(`  ${u.code}: ${u.email} / ${password}`);
    console.log(`Console: http://localhost:3004/pf/operateurs/${created.tenant_id}`);
    console.log(
      `Back-office: http://localhost:3004/bo (login ${email} ou caissier-${code.toLowerCase()}@test.imf etc.)`
    );
  } finally {
    await admin.end();
    await appPool.end();
  }
}

main().catch(err => {
  console.error('\n✗ Echec:', err instanceof Error ? err.message : err);
  if (err && typeof err === 'object' && 'cause' in err)
    console.error((err as { cause?: unknown }).cause);
  process.exitCode = 1;
});
