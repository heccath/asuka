// Support E2E (parcours API réel) :
//   - setupTenant : crée un tenant de test TESTE2E (structure, utilisateurs
//     agent/caissier×2/dg avec hash bcrypt, rôles RBAC copiés du template
//     DEMO, produit de crédit, plan comptable minimal, caisse) ;
//   - seedOtp : insère un code OTP connu (000000) pour un user + purpose
//     (même pattern que les tests Vitest — les codes sont hachés en base) ;
//   - cleanupTenant : suppression complète (ordre FK descendant), idempotente.
import { createHash } from 'node:crypto';

import bcrypt from 'bcryptjs';
import { Client } from 'pg';

export const ADMIN_URL =
  process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';

/** Mot de passe des comptes E2E (politique : 8+, majuscule, minuscule, chiffre). */
export const E2E_PASSWORD = process.env.E2E_PASSWORD ?? 'E2ePass2026!';
/** Code OTP injecté en base pour les actions sensibles (haché en clair). */
export const E2E_OTP = process.env.E2E_OTP ?? '000000';

export const TENANT_CODE = 'TESTE2E';

export interface TenantFixture {
  admin: Client;
  tenantId: string;
  structureId: string;
  productId: string;
  registerId: string;
  /** Identifiants des utilisateurs (uuid) par rôle. */
  userIds: { agent: string; caissier1: string; caissier2: string; dg: string };
  /** Emails des utilisateurs (login HTTP). */
  emails: { agent: string; caissier1: string; caissier2: string; dg: string };
}

export function otpHash(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/** Insère un code OTP valide 5 min pour un utilisateur + purpose. */
export async function seedOtp(admin: Client, userId: string, purpose: string): Promise<void> {
  await admin.query(
    `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
     VALUES ($1::uuid, $2, $3, now() + interval '5 minutes')`,
    [userId, purpose, otpHash(E2E_OTP)]
  );
}

/**
 * Login HTTP (sans MFA) → jeton d'accès. Le login est limité par IP
 * (authLimiter : 10/min — security.md §2) : on retente en cas de 429 avec
 * backoff, pour rendre la suite robuste aux runs rapprochés (max ~90 s).
 */
export async function loginHttp(apiUrl: string, identifier: string): Promise<string> {
  for (let attempt = 1; attempt <= 18; attempt += 1) {
    const res = await fetch(`${apiUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier, password: E2E_PASSWORD }),
    });
    if (res.status === 429) {
      await new Promise(r => setTimeout(r, 5_000));
      continue;
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Login ${identifier} → ${res.status}: ${body}`);
    }
    const data = (await res.json()) as { token?: string };
    if (!data.token) throw new Error(`Login ${identifier} : jeton absent (MFA ?)`);
    return data.token;
  }
  throw new Error(`Login ${identifier} : rate limit persistant (429).`);
}

/**
 * Crée le tenant de test (idempotent : purge d'un éventuel résidu TESTE2E
 * d'un run interrompu). Retourne le fixture prêt à l'emploi.
 */
export async function setupTenant(): Promise<TenantFixture> {
  const admin = new Client({ connectionString: ADMIN_URL, options: '-c timezone=UTC' });
  await admin.connect();

  const stale = await admin.query<{ id: string }>(
    `SELECT id FROM tenants WHERE code = '${TENANT_CODE}'`
  );
  if (stale.rows[0]) {
    await cleanupTenant(admin, stale.rows[0].id);
  }

  const passHash = await bcrypt.hash(E2E_PASSWORD, 12);

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('${TENANT_CODE}', 'Tenant E2E', 'SN', 'XOF', 'essai') RETURNING id`
  );
  const tenantId = t.rows[0].id;

  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone)
     VALUES ($1, 'agence', 'Agence E2E', 'Dakar') RETURNING id`,
    [tenantId]
  );
  const structureId = s.rows[0].id;

  // Utilisateurs (sans MFA — le login E2E passe en une étape ; les OTP des
  // actions sensibles sont injectés en base, cf. seedOtp).
  const users: { key: keyof TenantFixture['userIds']; email: string }[] = [
    { key: 'agent', email: 'agent@e2e.test' },
    { key: 'caissier1', email: 'caissier1@e2e.test' },
    { key: 'caissier2', email: 'caissier2@e2e.test' },
    { key: 'dg', email: 'dg@e2e.test' },
  ];
  const userIds = {} as TenantFixture['userIds'];
  const emails = {} as TenantFixture['emails'];
  for (const u of users) {
    const r = await admin.query<{ id: string }>(
      `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status, mfa_enabled)
       VALUES ($1, $2, 'operateur', $3, $4, 'actif', false) RETURNING id`,
      [tenantId, structureId, u.email, passHash]
    );
    userIds[u.key] = r.rows[0].id;
    emails[u.key] = u.email;
  }

  // Rôles agent / caissier / dg / chef_agence + permissions copiées des
  // templates plateforme (tenant_id IS NULL — migrations 0014/0028/0029).
  await admin.query(
    `INSERT INTO roles (tenant_id, code, name, is_template)
     SELECT $1::uuid, r.code, r.name, false
     FROM (VALUES
       ('agent', 'Agent de terrain'),
       ('caissier', 'Caissier'),
       ('chef_agence', 'Chef d’agence'),
       ('dg', 'Directeur général')
     ) AS r(code, name)
     ON CONFLICT (tenant_id, code) DO NOTHING`,
    [tenantId]
  );
  await admin.query(
    `INSERT INTO role_permissions (role_id, module, action)
     SELECT p.id, rp.module, rp.action
     FROM roles p
     JOIN roles d ON d.tenant_id IS NULL AND d.code = p.code
     JOIN role_permissions rp ON rp.role_id = d.id
     WHERE p.tenant_id = $1::uuid
     ON CONFLICT (role_id, module, action) DO NOTHING`,
    [tenantId]
  );
  await admin.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT u.id, r.id
     FROM users u
     JOIN roles r ON r.tenant_id = u.tenant_id
     WHERE u.tenant_id = $1::uuid
       AND ((u.email = 'agent@e2e.test' AND r.code = 'agent')
         OR (u.email IN ('caissier1@e2e.test', 'caissier2@e2e.test') AND r.code = 'caissier')
         OR (u.email = 'dg@e2e.test' AND r.code = 'dg'))
     ON CONFLICT DO NOTHING`,
    [tenantId]
  );

  // Produit de crédit (paramètres + frais — cf. crédits.test.ts).
  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (tenant_id, code, name, type, status)
     VALUES ($1, 'E2E-CREDIT', 'Credit E2E', 'credit_individuel', 'actif') RETURNING id`,
    [tenantId]
  );
  const productId = p.rows[0].id;
  await admin.query(
    `INSERT INTO product_parameters (product_id, key, value) VALUES
     ($1, 'montant_min', '{"v":100000}'),
     ($1, 'montant_max', '{"v":2000000}'),
     ($1, 'duree_min', '{"v":1}'),
     ($1, 'duree_max', '{"v":12}'),
     ($1, 'taux', '{"mode":"degressif","valeur":24}'),
     ($1, 'echeances', '{"frequence":"mensuel","amortissement":"constant"}')`,
    [productId]
  );
  await admin.query(
    `INSERT INTO product_fees (product_id, fee_type, mode, value, imputation) VALUES
     ($1, 'dossier', 'pourcentage', 2, 'client'),
     ($1, 'assurance', 'pourcentage', 1, 'client')`,
    [productId]
  );

  // Caisse (plafond opération 250 000 — au-delà : double validation US-O-03).
  const r = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (tenant_id, structure_id, type, name, op_cap)
     VALUES ($1, $2, 'agence', 'Caisse E2E', 250000) RETURNING id`,
    [tenantId, structureId]
  );
  const registerId = r.rows[0].id;

  // Plan comptable minimal — le postage automatique résout les comptes par
  // code SYSCOHADA (SP10-T1, même liste que crédits.test.ts).
  const CHART: [string, string, number, string][] = [
    ['411000', 'Clients — crédits en cours', 4, 'actif'],
    ['416000', 'Clients créditeurs — épargne (dépôts)', 4, 'passif'],
    ['471000', "Comptes d'attente / transitoires", 4, 'actif'],
    ['521000', 'Banques — comptes à vue', 5, 'actif'],
    ['531000', 'Caisse — siège', 5, 'actif'],
    ['532000', 'Caisse — agences', 5, 'actif'],
    ['533000', 'Caisse — points de service', 5, 'actif'],
    ['534000', 'Caisse — mobile (agents)', 5, 'actif'],
    ['661000', 'Intérêts servis sur épargne', 6, 'charge'],
    ['761000', 'Intérêts et produits assimilés — crédits', 7, 'produit'],
    ['762000', 'Commissions et courtages', 7, 'produit'],
    ['763000', 'Frais de dossier et pénalités', 7, 'produit'],
  ];
  for (const [code, label, klass, type] of CHART) {
    await admin.query(
      `INSERT INTO chart_accounts (tenant_id, code, label, class, type, is_system)
       VALUES ($1, $2, $3, $4, $5::account_class_type, true)`,
      [tenantId, code, label, klass, type]
    );
  }

  return {
    admin,
    tenantId,
    structureId,
    productId,
    registerId,
    userIds,
    emails,
  };
}

/** Supprime toutes les données du tenant de test (ordre FK descendant). */
export async function cleanupTenant(admin: Client, tenantId: string): Promise<void> {
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(
    `DELETE FROM user_sessions WHERE user_id IN
     (SELECT id FROM users WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM otp_codes WHERE user_id IN
     (SELECT id FROM users WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM user_roles WHERE user_id IN
     (SELECT id FROM users WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(`DELETE FROM journal_lines WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM journal_entries WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM chart_accounts WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM cash_operations WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(
    `DELETE FROM cash_transfers WHERE from_register IN
     (SELECT id FROM cash_registers WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM discrepancy_procedures WHERE closure_id IN
     (SELECT id FROM cash_closures WHERE register_id IN
      (SELECT id FROM cash_registers WHERE tenant_id = $1::uuid))`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM cash_counts WHERE closure_id IN
     (SELECT id FROM cash_closures WHERE register_id IN
      (SELECT id FROM cash_registers WHERE tenant_id = $1::uuid))`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM cash_closures WHERE register_id IN
     (SELECT id FROM cash_registers WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(`DELETE FROM disbursements WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM cash_registers WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM installments WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(
    `DELETE FROM loan_schedules WHERE contract_id IN
     (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM guarantees WHERE contract_id IN
     (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM loan_evaluations WHERE application_id IN
     (SELECT id FROM loan_applications WHERE client_id IN
      (SELECT id FROM clients WHERE tenant_id = $1::uuid))`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM committee_votes WHERE application_id IN
     (SELECT id FROM loan_applications WHERE client_id IN
      (SELECT id FROM clients WHERE tenant_id = $1::uuid))`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM application_decisions WHERE application_id IN
     (SELECT id FROM loan_applications WHERE client_id IN
      (SELECT id FROM clients WHERE tenant_id = $1::uuid))`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM loan_applications WHERE client_id IN
     (SELECT id FROM clients WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM client_documents WHERE client_id IN
     (SELECT id FROM clients WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(`DELETE FROM kyc_refusals WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(
    `DELETE FROM kyc_checks WHERE client_id IN
     (SELECT id FROM clients WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM arrears WHERE contract_id IN
     (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(`DELETE FROM contracts WHERE tenant_id = $1::uuid`, [tenantId]);
  // Groupes solidaires (E2) : membres/cycles en cascade, avant les clients.
  await admin.query(`DELETE FROM solidary_groups WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM clients WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(
    `DELETE FROM product_fees WHERE product_id IN
    (SELECT id FROM products WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(
    `DELETE FROM product_parameters WHERE product_id IN
    (SELECT id FROM products WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(`DELETE FROM products WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(
    `DELETE FROM role_permissions WHERE role_id IN
    (SELECT id FROM roles WHERE tenant_id = $1::uuid)`,
    [tenantId]
  );
  await admin.query(`DELETE FROM roles WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM users WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM structures WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [tenantId]);
}
