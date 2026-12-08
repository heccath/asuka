// Fixtures de test — opérateur UNIQUE (migration 0052, ADR-007).
//
// Avant, chaque test créait son propre tenant (`INSERT INTO tenants`) et
// s'exécutait dans `app_set_current_tenant()`. Il n'y a plus qu'un opérateur :
// les tests partagent la même ligne `operator` et n'ont plus de session tenant.
//
// Le scopage par STRUCTURE est conservé : c'est ce que les tests vérifient
// réellement (« un chargé d'agence ne voit que son agence »).
import type { Client } from 'pg';

export interface TestCtx {
  userId?: string;
  structureId?: string;
  impersonatorId?: string;
}

/**
 * Tables préservées par `resetBusinessData` : l'opérateur et ses référentiels.
 *
 * `roles` ET `role_permissions` forment le catalogue RBAC de l'opérateur
 * (seed 0007) : ce sont des données de RÉFÉRENTIEL, pas des données de test.
 * Les purgeurs les effaçaient, ce qui vidait le menu de `/me` et faisait
 * échouer tout test de permissions. Chaque test ne fait que rattacher ses
 * utilisateurs à ces rôles via `user_roles`, qui est bien purgée.
 *
 * De même `permission_groups` (profils de guichet, ex. « Guichet ») porte un
 * référentiel : on le conserve.
 */
const KEEP_TABLES = [
  'schema_migrations',
  'operator',
  'chart_accounts',
  'products',
  'roles',
  'role_permissions',
  'role_delegations',
  'permission_groups',

  'integration_providers',
];

/**
 * Garantit l'existence des deux rôles racine et renvoie leurs id.
 *
 * `system` est la racine technique (migration 0035, seul à pouvoir
 * impersonner n'importe quel compte), `super_admin` l'administrateur de
 * l'opérateur (ADR-007). Ils sont insérés en `ON CONFLICT DO NOTHING` pour
 * que le test n dépende pas du seed ni de l'ordre d'exécution des fichiers.
 */
export async function ensureRootRoles(
  admin: Client
): Promise<{ system: string; superAdmin: string }> {
  const r = await admin.query<{ code: string; id: string }>(
    `INSERT INTO roles (code, name, is_template)
     VALUES ('system', 'Racine technique', true),
            ('super_admin', 'Administrateur', true)
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
     RETURNING code, id`
  );
  const byCode = new Map(r.rows.map(row => [row.code, row.id]));
  return {
    system: byCode.get('system') as string,
    superAdmin: byCode.get('super_admin') as string,
  };
}

/** Id de l'opérateur unique (la seule ligne de la table `operator`). */
export async function operatorId(admin: Client): Promise<string> {
  const r = await admin.query<{ id: string }>('SELECT id::text FROM operator LIMIT 1');
  const id = r.rows[0]?.id;
  if (!id) {
    throw new Error(
      'Opérateur absent : lancez `yarn workspace @repo/database migrate && yarn workspace @repo/database seed`.'
    );
  }
  return id;
}

/**
 * Crée (ou recrée) un rôle de TEST et renvoie son id.
 *
 * `resetBusinessData` préserve `roles` — c'est un référentiel, pas une donnée
 * de test. Combiné à `roles.code` UNIQUE (migration 0056), cela veut dire
 * qu'un rôle créé par un test survit au run suivant et provoque un conflit
 * d'unicité. Ce helper supprime d'abord les rôles portant ce code : le test
 * est ainsi rejouable autant de fois que voulu, et deux fichiers peuvent
 * utiliser le même code sans se marcher dessus.
 *
 * N'utilisez pas ce helper pour les rôles racine (`system`, `super_admin`) :
 * ceux-là viennent du seed 0007, voir `ensureRootRoles`.
 */
export async function createTestRole(
  admin: Client,
  code: string,
  name: string,
  opts: { isTemplate?: boolean; permissions?: { module: string; action: string }[] } = {}
): Promise<string> {
  // Les pivotées d'abord : role_permissions est en CASCADE sur role_id, mais
  // on reste explicite pour ne pas dépendre du comportement du FK.
  await admin.query(
    `DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE code = $1)`,
    [code]
  );
  await admin.query('DELETE FROM roles WHERE code = $1', [code]);

  const r = await admin.query<{ id: string }>(
    `INSERT INTO roles (code, name, is_template, parent_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [
      code,
      name,
      opts.isTemplate ?? false,
      // Héritage de la matrice racine (seed 0009) — mais UNIQUEMENT si le
      // test ne définit pas ses propres permissions.
      //
      // Pourquoi cette condition : plusieurs suites construisent des rôles à
      // périmètre volontaire pour tester le REFUS d'une permission (ex.
      // groups.test.ts : le rôle `jrole_groups_dg` ne reçoit que `groupes.lire` et
      // le test vérifie que `groupes.creer` est bien refusé). Hériter de
      // `super_admin` donnerait 62 permissions à ces rôles et inverserait
      // la restriction testée.
      //
      // Sans permissions explicites, le rôle est une coquille (symptôme observé :
      // `/api/v1/me` renvoie un menu vide et le back-office est inutilisable)
      // → on lui rattache `super_admin`.
      (opts.permissions?.length ?? 0) === 0 && !code.startsWith('jrole_')
        ? ((await admin.query<{ id: string }>(`SELECT id FROM roles WHERE code = 'super_admin'`))
            .rows[0]?.id ?? null)
        : null,
    ]
  );
  const id = r.rows[0].id;

  for (const p of opts.permissions ?? []) {
    await admin.query(
      `INSERT INTO role_permissions (role_id, module, action) VALUES ($1, $2, $3)
       ON CONFLICT (role_id, module, action) DO NOTHING`,
      [id, p.module, p.action]
    );
  }
  return id;
}

/**
 * Supprime les rôles de TEST portant l'un des `codes` donnés.
 *
 * À appeler dans le `beforeAll` d'un fichier qui crée des rôles via le
 * SERVICE applicatif (`createRole`) plutôt que via `createTestRole` : ces
 * rôles-là échappent à la purge, et `roles.code` étant UNIQUE (migration
 * 0056), un run interrompu ferait échouer le run suivant.
 *
 * Les permissions sont purgées d'abord (CASCADE côté FK, mais on reste
 * explicite) et les rattachements `user_roles` aussi.
 */
export async function purgeTestRoles(admin: Client, codes: string[]): Promise<void> {
  if (codes.length === 0) return;
  await admin.query(
    `DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE code = ANY($1::text[]))`,
    [codes]
  );
  await admin.query(
    `DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles WHERE code = ANY($1::text[]))`,
    [codes]
  );
  await admin.query('DELETE FROM roles WHERE code = ANY($1::text[])', [codes]);
}

/**
 * Crée une structure (siège ou agence) rattachée à `parentId` (optionnel).
 *
 * ⚠️ Volontairement nommée `createStructureRow` et non `createStructure` :
 * `structures/service.ts` exporte déjà un `createStructure` métier (celui de
 * l'API). Importer les deux dans un même fichier de test créerait une
 * collision de nom. Le suffixe `Row` rappelle qu'il s'agit d'un INSERT direct
 * en base, sans passer par le service ni par l'audit.
 */
export async function createStructureRow(
  admin: Client,
  name: string,
  type: 'siege' | 'agence',
  parentId?: string,
  zone?: string
): Promise<string> {
  const r = await admin.query<{ id: string }>(
    `INSERT INTO structures (parent_id, type, name, zone)
     VALUES ($1::uuid, $2, $3, $4) RETURNING id`,
    [parentId ?? null, type, name, zone ?? null]
  );
  return r.rows[0].id;
}

/** Crée un utilisateur rattaché à `structureId` (null = périmètre global). */
export async function createUser(
  admin: Client,
  email: string,
  passwordHash: string,
  structureId?: string
): Promise<string> {
  const r = await admin.query<{ id: string }>(
    `INSERT INTO users (structure_id, level, email, password_hash, status)
     VALUES ($1::uuid, 'operateur', $2, $3, 'actif') RETURNING id`,
    [structureId ?? null, email, passwordHash]
  );
  return r.rows[0].id;
}

/** Rattache un utilisateur à un rôle. */
export async function assignRole(admin: Client, userId: string, roleId: string): Promise<void> {
  await admin.query(
    `INSERT INTO user_roles (user_id, role_id) VALUES ($1::uuid, $2::uuid)
     ON CONFLICT DO NOTHING`,
    [userId, roleId]
  );
}

/**
 * Exécute `fn` dans une transaction applicative, avec la session RLS
 * structure + utilisateur. L'opérateur est implicite (plus de session tenant).
 */
export async function asOperator(
  app: Client,
  ctx: TestCtx,
  fn: () => Promise<void>
): Promise<void> {
  await app.query('BEGIN');
  if (ctx.structureId) {
    await app.query('SELECT app_set_current_structure($1)', [ctx.structureId]);
  }
  if (ctx.userId) {
    await app.query('SELECT app_set_current_user($1)', [ctx.userId]);
  }
  if (ctx.impersonatorId) {
    await app.query('SELECT app_set_current_impersonator($1)', [ctx.impersonatorId]);
  }
  try {
    await fn();
    await app.query('COMMIT');
  } catch (err) {
    await app.query('ROLLBACK').catch(() => undefined);
    throw err;
  }
}

/**
 * Purge les données métier entre deux fichiers de test.
 * L'opérateur et le plan comptable (seed 0006) sont conservés.
 *
 * On passe par une purge « toutes les tables sauf celles de référence »
 * plutôt qu'une liste : c'est plus robuste quand un module ajoute une table.
 */
export async function resetBusinessData(admin: Client): Promise<void> {
  const r = await admin.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename <> ALL($1::text[])`,
    [KEEP_TABLES]
  );
  const tables = r.rows.map(row => `"${row.tablename}"`).join(', ');
  if (tables) {
    await admin.query(`TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`);
  }
  // `users` est volontairement purgée : 30 tables la référencent en FK, et
  // l'exclure du TRUNCATE + CASCADE laisserait les comptes des runs précédents
  // en base (état partagé, identifiants d'e-mail uniques → collisions).
  //
  // Conséquence observée : le compte de développement `admin@asuka.test`
  // (seed 0007) disparaissait à chaque suite de tests, et la page /login
  // proposait des identifiants qui ne fonctionnaient plus — « Identifiants
  // invalides » alors que le seed venait d'être rejoué. On le recrée donc ici,
  // ce qui rend le fixture autonome vis-à-vis du seed.
  await ensureDevAdmin(admin);
}

/**
 * (Re)crée le compte administrateur de développement `admin@asuka.test`.
 *
 * `users` n'a AUCUNE contrainte d'unicité sur `email` (seuls `id` et
 * `invite_token` sont uniques) : `ON CONFLICT (email)` échouerait avec
 * « there is no unique or exclusion constraint matching ». On supprime donc
 * explicitement le compte avant de le recréer, ce qui rend l'opération
 * déterministe quel que soit l'état laissé par le run précédent.
 *
 * ⚠️ MOT DE PASSE DE DÉVELOPPEMENT, cf. packages/database/seeds/
 * 0007_rbac_operateur.sql. Ne jamais déployer ce compte.
 */
export async function ensureDevAdmin(admin: Client): Promise<void> {
  const superAdmin = await admin.query<{ id: string }>(
    `SELECT id FROM roles WHERE code = 'super_admin'`
  );
  const roleId = superAdmin.rows[0]?.id;
  if (!roleId) return;

  await admin.query(`DELETE FROM users WHERE email = 'admin@asuka.test'`);

  const created = await admin.query<{ id: string }>(
    `INSERT INTO users (structure_id, level, email, phone, password_hash, status, first_name, last_name)
     VALUES (NULL, 'operateur', 'admin@asuka.test', '+221700000001',
             '$2b$12$x5uf4iXIl./BN7XwvKmM8OH1eWFycKJ3VTDdw48zMeM3F10fUGPNa',
             'actif', 'Admin', 'Asuka')
     RETURNING id`
  );
  await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1::uuid, $2::uuid)`, [
    created.rows[0].id,
    roleId,
  ]);
}
