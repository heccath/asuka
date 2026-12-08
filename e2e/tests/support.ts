// Support E2E (parcours API réel) :
//   - setupOperator : crée le fixture de test autour de l'opérateur UNIQUE
//     (migration 0052, ADR-007) : structure de rattachement, utilisateurs
//     agent/caissier×2/dg avec hash bcrypt, rôles RBAC, produit de crédit,
//     caisse. Il n'y a plus de tenant : le fixture est isolé par un code
//     d'e-mail et un préfixe de nom, pas par une frontière de données ;
//   - seedOtp : insère un code OTP connu (000000) pour un user + purpose
//     (même pattern que les tests Vitest — les codes sont hachés en base) ;
//   - cleanupOperator : suppression complète (ordre FK descendant), idempotente.
import { createHash } from 'node:crypto';

import bcrypt from 'bcryptjs';
import { Client } from 'pg';

import { assertTestDatabase } from '../../scripts/assert-test-database.mjs';

// Pas de repli : ce fixture PURGE des données. Sans base de test dédiée (*_test,
// port local explicite hors 5432), la suite refuse de démarrer.
assertTestDatabase({
  env: process.env,
  urls: {
    DATABASE_URL: process.env.DATABASE_URL,
    APP_DATABASE_URL: process.env.APP_DATABASE_URL,
  },
});

export const ADMIN_URL = process.env.DATABASE_URL as string;

/** Mot de passe des comptes E2E (politique : 8+, majuscule, minuscule, chiffre). */
export const E2E_PASSWORD = process.env.E2E_PASSWORD ?? 'E2ePass2026!';
/** Code OTP injecté en base pour les actions sensibles (haché en clair). */
export const E2E_OTP = process.env.E2E_OTP ?? '000000';

/**
 * Préfixe commun à tous les objets créés par le fixture. Opérateur unique :
 * il n'y a plus d'identifiant de tenant à distinguer les données de test,
 * c'est donc ce marqueur qui identifie ce qu'il faut purger.
 */
export const E2E_MARKER = 'E2E';

export interface OperatorFixture {
  admin: Client;
  operatorId: string;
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
    let res: Response;
    try {
      res = await fetch(`${apiUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier, password: E2E_PASSWORD }),
      });
    } catch (err) {
      // Phase 9 (fin-F1) : `yarn workspace @repo/api dev` (tsc --watch +
      // node --watch, dev.mjs) peut redémarrer le process juste après que
      // Playwright a jugé le serveur « prêt » (healthcheck /health passé),
      // le temps d'une recompilation déclenchée par un fichier touché
      // juste avant — la toute première vraie requête tombe alors en
      // ECONNRESET/« fetch failed », jamais rejouée avant cette phase (la
      // boucle ne retentait que sur 429, pas sur un échec réseau).
      if (attempt === 18) throw err;
      await new Promise(r => setTimeout(r, 1_000));
      continue;
    }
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
 * Crée le fixture de test (idempotent : purge d'un éventuel résidu E2E d'un
 * run interrompu). Retourne le fixture prêt à l'emploi.
 *
 * Opérateur unique (ADR-007) : il n'y a plus de `tenants` à créer ni à purger.
 * Deux conséquences sur ce qui se faisait avant :
 *   - les rôles ne sont plus DUPLIQUÉS depuis des templates (tenant_id IS NULL) :
 *     `roles.code` est unique depuis la migration 0056. On lit donc la matrice
 *     globale seedée par 0007_rbac_operateur.sql, et on rattache les comptes
 *     aux rôles `agent_portail` / `dg` qui y existent.
 *   - le plan comptable n'est plus inséré par tenant : les seeds 0001/0006
 *     fournissent déjà les 87 comptes SYSCOHADA (dont tous ceux du parcours).
 *     On ne recrée rien — c'est aussi ce que fait le guide de contributions.
 *
 * L'isolation repose donc sur des MARQUEURS (code produit `E2E-CREDIT`, nom de
 * caisse `Caisse E2E`, domaine d'e-mail `@e2e.test`), plus sur une frontière
 * de données.
 */
export async function setupOperator(): Promise<OperatorFixture> {
  const admin = new Client({ connectionString: ADMIN_URL, options: '-c timezone=UTC' });
  await admin.connect();

  const stale = await admin.query<{ id: string }>(
    `SELECT id FROM users WHERE email LIKE '%@e2e.test' LIMIT 1`
  );
  if (stale.rows[0]) {
    await cleanupOperator(admin);
  }

  const op = await admin.query<{ id: string }>(`SELECT id FROM operator LIMIT 1`);
  const operatorId = op.rows[0].id;

  const passHash = await bcrypt.hash(E2E_PASSWORD, 12);

  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (type, name, zone)
     VALUES ('agence', 'Agence E2E', 'Dakar') RETURNING id`
  );
  const structureId = s.rows[0].id;

  // Utilisateurs (sans MFA — le login E2E passe en une étape ; les OTP des
  // actions sensibles sont injectés en base, cf. seedOtp).
  // Phase 9 (fin-F1) : la matrice RBAC à 8 rôles (migration 0103) a scindé
  // les permissions crédit/caisse hors de `agent_portail` (constat fait en
  // exécutant réellement ce parcours pour la première fois depuis cette
  // migration — jamais lancé en CI jusqu'ici). `agent_portail` seul ne porte
  // plus `credits.decider`/`credits.octroyer` (déplacés vers `agent_d1`) ni
  // aucun `caisse.*` (porté par `caissier`) — un même agent de terrain tient
  // ici tout le circuit (inscription → décision → décaissement), donc les
  // DEUX rôles crédit lui sont nécessaires ; les caissiers n'ont besoin que
  // du rôle caisse.
  const users: {
    key: keyof OperatorFixture['userIds'];
    email: string;
    level: string;
    roles: string[];
  }[] = [
    {
      key: 'agent',
      email: 'agent@e2e.test',
      level: 'organisation',
      roles: ['agent_portail', 'agent_d1'],
    },
    { key: 'caissier1', email: 'caissier1@e2e.test', level: 'organisation', roles: ['caissier'] },
    { key: 'caissier2', email: 'caissier2@e2e.test', level: 'organisation', roles: ['caissier'] },
    { key: 'dg', email: 'dg@e2e.test', level: 'operateur', roles: ['dg'] },
  ];
  const userIds = {} as OperatorFixture['userIds'];
  const emails = {} as OperatorFixture['emails'];
  for (const u of users) {
    const r = await admin.query<{ id: string }>(
      `INSERT INTO users (structure_id, level, email, password_hash, status, mfa_enabled)
       VALUES ($1, $2, $3, $4, 'actif', false) RETURNING id`,
      [structureId, u.level, u.email, passHash]
    );
    userIds[u.key] = r.rows[0].id;
    emails[u.key] = u.email;
  }

  // Rattachement aux rôles de la matrice globale (seed 0007).
  const roleRows = await admin.query<{ code: string; id: string }>(`SELECT code, id FROM roles`);
  const roleId = (code: string): string => {
    const hit = roleRows.rows.find(r => r.code === code);
    if (!hit) {
      throw new Error(
        `Rôle « ${code} » absent — lancez \`yarn workspace @repo/database seed\` avant l'E2E.`
      );
    }
    return hit.id;
  };
  for (const u of users) {
    for (const role of u.roles) {
      await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
        userIds[u.key],
        roleId(role),
      ]);
    }
  }

  // Produit de crédit (paramètres + frais — cf. crédits.test.ts).
  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('E2E-CREDIT', 'Credit E2E', 'credit_individuel', 'actif') RETURNING id`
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
    `INSERT INTO cash_registers (structure_id, type, name, op_cap)
     VALUES ($1, 'agence', 'Caisse E2E', 250000) RETURNING id`,
    [structureId]
  );
  const registerId = r.rows[0].id;

  // Plan comptable : fourni par les seeds 0001 (SYSCOHADA) et 0006. Les codes
  // utilisés par le parcours (411000, 521000, 531000, 761000…) y figurent.

  return {
    admin,
    operatorId,
    structureId,
    productId,
    registerId,
    userIds,
    emails,
  };
}

/** Supprime toutes les données du fixture E2E (ordre FK descendant). */
/**
 * Supprime toutes les données du fixture E2E (ordre FK descendant).
 * Idempotente.
 *
 * Opérateur unique (ADR-007) : plus de `tenant_id` permettant de purger en
 * une passe. On passe par deux marqueurs stables :
 *   - le rattachement `structure_id` des comptes `@e2e.test`, qui permet
 *     d'atteindre tout ce qui est rattaché (caisse, contrats, clients…) ;
 *   - le code produit `E2E-CREDIT` pour les lignes sans rattachement direct.
 */
export async function cleanupOperator(admin: Client): Promise<void> {
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);

  const del = async (sql: string) => {
    await admin.query(sql);
  };

  // Sous-requête de base : les caisses rattachées à la structure E2E.
  // Aucune table n'est aliée dans ces requêtes — `scope()` ne prend donc pas
  // de paramètre d'alias (PostgreSQL refuserait `cr.structure_id` ici, faute
  // d'alias dans le FROM).
  // Ces sous-requêtes sont déjà des `SELECT` complets : on les injecte donc
  // SANS paire de parenthèses supplémentaire (sinon « erreur de syntaxe »).
  const registers = `SELECT id FROM cash_registers
     WHERE structure_id IN (SELECT structure_id FROM users WHERE email LIKE '%@e2e.test')`;
  const contracts = `SELECT id FROM contracts
     WHERE structure_id IN (SELECT structure_id FROM users WHERE email LIKE '%@e2e.test')`;
  const clients = `SELECT id FROM clients
     WHERE structure_id IN (SELECT structure_id FROM users WHERE email LIKE '%@e2e.test')`;
  const applications = `SELECT id FROM loan_applications WHERE client_id IN (${clients})`;
  const schedules = `SELECT id FROM loan_schedules WHERE contract_id IN (${contracts})`;
  const s = `structure_id IN (SELECT structure_id FROM users WHERE email LIKE '%@e2e.test')`;

  // --- Caisse : compteurs, clôtures, opérations, caisses, décaissements ---
  // `cash_counts` ne se rattache qu'à sa clôture (`closure_id`, ON DELETE
  // CASCADE) : cette table n'a pas de `register_id`.
  await del(
    `DELETE FROM cash_counts WHERE closure_id IN
       (SELECT id FROM cash_closures WHERE register_id IN (${registers}))`
  );
  await del(`DELETE FROM cash_closures WHERE register_id IN (${registers})`);
  await del(`DELETE FROM cash_operations WHERE register_id IN (${registers})`);
  await del(`DELETE FROM disbursements WHERE register_id IN (${registers})`);
  await del(`DELETE FROM cash_registers WHERE ${s}`);

  // --- Crédits : échéances, garanties, arriérés, décisions ----------------
  await del(`DELETE FROM installments WHERE schedule_id IN (${schedules})`);
  await del(`DELETE FROM loan_schedules WHERE contract_id IN (${contracts})`);
  await del(`DELETE FROM guarantees WHERE contract_id IN (${contracts})`);
  await del(`DELETE FROM arrears WHERE contract_id IN (${contracts})`);
  await del(`DELETE FROM loan_evaluations WHERE application_id IN (${applications})`);
  await del(`DELETE FROM committee_votes WHERE application_id IN (${applications})`);
  await del(`DELETE FROM application_decisions WHERE application_id IN (${applications})`);
  // `contracts.application_id` référence `loan_applications.id` (circuit D1)
  // — le contrat doit être purgé AVANT la demande d'origine, sinon la
  // contrainte de clé étrangère bloque la suppression de la demande.
  await del(`DELETE FROM contracts WHERE ${s}`);
  await del(`DELETE FROM loan_applications WHERE client_id IN (${clients})`);

  // --- Clients : documents, KYC, groupes solidaires ------------------------
  // `client_consents` (phase 6, migration 0105) : jamais ajoutée ici avant
  // la phase 9 — la purge des clients échouait sur sa contrainte de clé
  // étrangère dès qu'un parcours E2E capturait un consentement (inscription
  // en ligne, demande de crédit).
  await del(`DELETE FROM client_consents WHERE client_id IN (${clients})`);
  // `mobile_money_payments` (phase 7, migration 0108) : même raison — purge
  // préventive si un futur parcours E2E en vient à exercer le webhook.
  await del(`DELETE FROM mobile_money_payments WHERE client_id IN (${clients})`);
  await del(`DELETE FROM client_documents WHERE client_id IN (${clients})`);
  await del(`DELETE FROM kyc_refusals WHERE client_id IN (${clients})`);
  await del(`DELETE FROM kyc_checks WHERE client_id IN (${clients})`);
  // `solidary_groups` est rattachée au PRODUIT (`product_id`), pas à une
  // structure ni à un auteur : on la purge donc via les produits E2E.
  await del(
    `DELETE FROM solidary_groups WHERE product_id IN
       (SELECT id FROM products WHERE code IN ('E2E-CREDIT', 'E2E-GROUPE'))`
  );
  await del(`DELETE FROM clients WHERE ${s}`);

  // --- Produits E2E : frais et paramètres avant le produit ----------------
  // `E2E-NEW` est créé par le test « paramétrage » via l'UI : son code produit
  // étant GLOBAL (plus de tenant), il doit être purgé explicitement, sinon le
  // run suivant échoue sur « Code produit déjà utilisé ».
  const e2eProducts = `SELECT id FROM products
     WHERE code IN ('E2E-CREDIT', 'E2E-GROUPE', 'E2E-NEW')`;
  await del(`DELETE FROM product_fees WHERE product_id IN (${e2eProducts})`);
  await del(`DELETE FROM product_parameters WHERE product_id IN (${e2eProducts})`);
  await del(`DELETE FROM products WHERE code IN ('E2E-CREDIT', 'E2E-GROUPE', 'E2E-NEW')`);

  // --- Audit, OTP, comptes et structure ------------------------------------
  // Le journal comptable n'est PAS purgé ici : `journal_entries` n'a ni
  // `structure_id` ni lien vers un compte E2E, et l'opérateur étant unique on
  // ne peut plus le borner par tenant. Le purge global est fait par
  // `operator-fixtures.ts` (tests Vitest) et par `yarn workspace
  // @repo/database db:reset` — voir docs/contributing.md.
  await del(
    `DELETE FROM audit_log
       WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@e2e.test')
          OR ${s}`
  );
  await del(
    `DELETE FROM otp_codes WHERE user_id IN
       (SELECT id FROM users WHERE email LIKE '%@e2e.test')`
  );
  await del(
    `DELETE FROM user_roles WHERE user_id IN
       (SELECT id FROM users WHERE email LIKE '%@e2e.test')`
  );
  // `discrepancy_procedures.resolved_by`/`.created_by` (migration 0090) ne
  // sont PAS en ON DELETE CASCADE sur users — une procédure d'écart laissée
  // par un run précédent (ex. interrompu avant son propre nettoyage) bloque
  // alors la suppression des utilisateurs e2e de CE run avec le même e-mail
  // (`users` n'a aucune contrainte d'unicité sur l'e-mail, voir
  // db/operator-fixtures.ts) — purge explicite par e-mail plutôt que par
  // structure courante, pour rattraper aussi les résidus d'un run antérieur.
  await del(
    `DELETE FROM discrepancy_procedures WHERE resolved_by IN
       (SELECT id FROM users WHERE email LIKE '%@e2e.test')
        OR created_by IN (SELECT id FROM users WHERE email LIKE '%@e2e.test')`
  );
  await del(`DELETE FROM users WHERE email LIKE '%@e2e.test'`);
  await del(`DELETE FROM structures WHERE name = 'Agence E2E'`);
}
