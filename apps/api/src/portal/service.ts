// Service Portail self-service opérateur (SP18 — US-P-12 → 14, 17, 18).
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { randomBytes } from 'crypto';

import { and, eq, inArray, ne, sql } from 'drizzle-orm';

import { hashPassword } from '../auth/password.js';
import { revokeAllUserSessions } from '../auth/tokens.js';
import { getPermissions } from '../common/auth/permissions.js';
import { normalizePhone } from '../common/phone.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { isUniqueViolation } from '../db/pg-errors.js';
import { operator, rolePermissions, roles, structures, userRoles, users } from '../db/schema.js';
import { HttpError } from '../http-errors.js';
import { inviteUrl, loginUrl } from '../notifications/links.js';
import { sendNotification } from '../notifications/service.js';
import { assertNoCreditCycleCumulation } from '../roles/service.js';
import { structureInScope } from '../structures/service.js';

/**
 * fin-C2 (phase 4) : un responsable qui ne porte pas lui-même
 * `roles.configurer` ne peut pas attribuer un rôle qui donne `roles.configurer`
 * — sans quoi n'importe quel porteur de `utilisateurs.configurer` (ex.
 * `chef_agence`, phase 1) pourrait créer un compte `dg` et s'octroyer, par ce
 * détour, l'autorité RBAC qu'il n'a pas. Portée volontairement limitée à ce
 * cas précis (celui nommé par plan-finalisation.md C2 : « un caissier ne peut
 * pas créer un compte avec roles.configurer ») plutôt qu'à une égalité stricte
 * de permissions : une IMF à 8 rôles larges x permissions fines (RG-Q5)
 * repose sur des rôles SPÉCIALISÉS, pas hiérarchiques — `chef_agence` doit
 * pouvoir créer un `caissier` qui détient `caisse.ouvrir`/`epargne.creer`
 * sans que `chef_agence` les détienne lui-même. Exiger un sous-ensemble
 * strict casserait cet usage déjà décidé et testé (phase 1) ; voir
 * decisions-phase4.md DEC-P4-elevation.
 */
async function assertNoRbacGovernanceElevation(
  actorId: string,
  grantedPermissions: { module: string; action: string }[]
): Promise<void> {
  const grantsRbacGovernance = grantedPermissions.some(
    p => p.module === 'roles' && p.action === 'configurer'
  );
  if (!grantsRbacGovernance) return;
  const actorPermissions = await getPermissions(actorId);
  const actorCanGovernRbac = actorPermissions.some(
    p => p.module === 'roles' && p.action === 'configurer'
  );
  if (!actorCanGovernRbac) {
    throw new HttpError(
      'Élévation de privilège refusée : seul un porteur de roles.configurer peut attribuer un rôle qui donne roles.configurer (fin-C2).',
      403,
      'forbidden'
    );
  }
}

// RG-Q5-CUMUL (phase 4) : vérifie, AVANT d'écrire user_roles, que le cumul des
// permissions des rôles demandés (tous rôles confondus) ne viole pas la
// séparation des tâches du cycle de crédit — voir roles/service.ts pour le
// détail et la portée. `dg`/`super_admin`/`system` sont exemptés de CE
// contrôle (ce sont les rôles racine/opérateur-entier, qui cumulent le cycle
// par construction) — mais jamais de l'élévation RBAC ci-dessus, qui
// s'applique quel que soit le rôle demandé, `dg` inclus : c'est précisément
// le cas qu'elle doit intercepter.
async function assertRoleAssignmentAllowed(
  actorId: string,
  db: ReturnType<typeof getDb>,
  roleCodes: string[],
  roleByCode: Map<string, { id: string }>
): Promise<void> {
  const roleIds = roleCodes.map(c => roleByCode.get(c)!.id);
  const perms = await db
    .select({ module: rolePermissions.module, action: rolePermissions.action })
    .from(rolePermissions)
    .where(inArray(rolePermissions.roleId, roleIds));
  await assertNoRbacGovernanceElevation(actorId, perms);
  if (roleCodes.some(c => c === 'dg' || c === 'super_admin' || c === 'system')) return;
  assertNoCreditCycleCumulation(perms);
}

export interface TenantConfig {
  branding?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  billing?: Record<string, unknown>;
  [key: string]: unknown;
}
export interface PortalView {
  tenant: {
    code: string;
    name: string;
    country: string;
    currency: string;
    status: string;
    config: TenantConfig;
  };
  features: { flagKey: string; enabled: boolean }[];
  kpis: { users: number; products: number; structures: number; contracts: number };
}
export interface UserView {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  /** Identifiant de la structure de rattachement (agence ou siège). */
  structureId?: string | null;
  structure: string | null;
  roles: string[];
  status: string;
}

/** Id de l'opérateur unique (migration 0052, ADR-007). */
async function currentOperatorId(): Promise<string> {
  const db = getDb();
  const row = (await db.execute<{ id: string }>(sql`SELECT id::text FROM operator LIMIT 1`))
    .rows[0];
  if (!row?.id)
    throw new HttpError(
      'Opérateur absent : la table `operator` est vide (lancez le seed).',
      400,
      'bad_request'
    );
  return row.id;
}

async function readConfig(): Promise<TenantConfig> {
  const db = getDb();
  const row = await db.select({ config: operator.config }).from(operator).limit(1);
  return (row[0]?.config ?? {}) as TenantConfig;
}

async function writeConfig(
  action: string,
  before: TenantConfig,
  after: TenantConfig
): Promise<void> {
  const db = getDb();
  await db
    .update(operator)
    .set({ config: after, updatedAt: new Date() })
    .where(eq(operator.id, await currentOperatorId()));
  await auditWrite({
    action,
    entityType: 'operator',
    entityId: await currentOperatorId(),
    before: before as unknown as Record<string, unknown>,
    after: after as unknown as Record<string, unknown>,
  });
}

export async function getPortal(): Promise<PortalView> {
  const db = getDb();
  const tenantId = await currentOperatorId();
  const [tenantRow, flagRows, kpiRows] = await Promise.all([
    db.select().from(operator).where(eq(operator.id, tenantId)).limit(1),
    Promise.resolve(await listFeatureFlags()),
    db.execute<{ users: number; products: number; structures: number; contracts: number }>(
      sql`SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM products) AS products, (SELECT count(*) FROM structures) AS structures, (SELECT count(*) FROM contracts) AS contracts`
    ),
  ]);
  const k = kpiRows.rows[0] ?? { users: 0, products: 0, structures: 0, contracts: 0 };
  const t = tenantRow[0];
  return {
    tenant: {
      code: t?.code ?? '',
      name: t?.name ?? '',
      country: t?.country ?? '',
      currency: t?.baseCurrency ?? '',
      status: t?.status ?? '',
      config: (t?.config ?? {}) as TenantConfig,
    },
    features: flagRows.map(f => ({ flagKey: f.flagKey, enabled: f.enabled })),
    kpis: {
      users: Number(k.users ?? 0),
      products: Number(k.products ?? 0),
      structures: Number(k.structures ?? 0),
      contracts: Number(k.contracts ?? 0),
    },
  };
}

export interface BrandingInput {
  displayName?: string;
  logoUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
}
export async function updateBranding(_actor: string, input: BrandingInput): Promise<TenantConfig> {
  const before = await readConfig();
  const after = { ...before, branding: { ...(before.branding ?? {}), ...input } };
  await writeConfig('portal.branding_updated', before, after);
  return after;
}

export interface SettingsInput {
  currencies?: string[];
  languages?: string[];
  rules?: Record<string, unknown>;
}
export async function updateSettings(_actor: string, input: SettingsInput): Promise<TenantConfig> {
  const before = await readConfig();
  const after = { ...before, settings: { ...(before.settings ?? {}), ...input } };
  await writeConfig('portal.settings_updated', before, after);
  return after;
}

const KNOWN_FLAGS = new Set([
  'multi_devises',
  'multi_langues',
  'epargne_en_ligne',
  'tontine',
  'mobile_money',
  'comptabilite_auto',
  'reporting_avance',
]);
/**
 * Feature flags de l'opérateur.
 *
 * La table `tenant_feature_flags` a été supprimée (migration 0052) : il n'y a
 * plus qu'un opérateur, les drapeaux sont donc stockés dans
 * `operator.config.features` — un objet `{ [flagKey]: boolean }`.
 */
export async function listFeatureFlags(): Promise<{ flagKey: string; enabled: boolean }[]> {
  const config = await readConfig();
  const flags = (config as { features?: Record<string, boolean> }).features ?? {};
  return [...KNOWN_FLAGS].map(flagKey => ({ flagKey, enabled: flags[flagKey] === true }));
}
export async function setFeatureFlag(
  // L'acteur n'est plus stocké : les drapeaux vivent dans `operator.config`
  // (JSONB), qui n'a pas de colonne `updated_by`. Il reste dans la signature
  // pour ne pas casser le contrat HTTP du service.
  _actor: string,
  flagKey: string,
  enabled: boolean
): Promise<{ flagKey: string; enabled: boolean }> {
  if (!KNOWN_FLAGS.has(flagKey))
    throw new HttpError(`Feature flag inconnu : ${flagKey}`, 400, 'bad_request');
  const before = await readConfig();
  const flags = { ...((before as { features?: Record<string, boolean> }).features ?? {}) };
  const previous = flags[flagKey] === true;
  flags[flagKey] = enabled;
  await writeConfig('portal.feature_flag_updated', before, {
    ...before,
    features: flags,
  } as TenantConfig);
  await auditWrite({
    action: 'portal.feature_flag_updated',
    entityType: 'operator',
    entityId: await currentOperatorId(),
    after: { flagKey, enabled, previous },
  });
  return { flagKey, enabled };
}

export async function listUsers(): Promise<UserView[]> {
  const db = getDb();
  const rows = await db.select().from(users);
  const result: UserView[] = [];
  for (const r of rows) {
    const uRoles = await db
      .select({ code: roles.code })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(eq(userRoles.userId, r.id));
    const struct = r.structureId
      ? await db
          .select({ name: structures.name })
          .from(structures)
          .where(eq(structures.id, r.structureId))
          .limit(1)
      : [];
    result.push({
      id: r.id,
      email: r.email,
      phone: r.phone,
      firstName: r.firstName,
      lastName: r.lastName,
      structureId: r.structureId ?? null,
      structure: struct[0]?.name ?? null,
      roles: uRoles.map(x => x.code),
      status: r.status,
    });
  }
  return result;
}

export interface CreateUserInput {
  email?: string;
  phone: string;
  firstName: string;
  lastName: string;
  password?: string;
  structureId: string;
  roleCodes: string[];
}
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DUMMY_HASH = '$2a$12$invalidplaceholder0000000000000000000000000000000';

/**
 * `true` si l'acteur porte un rôle d'administration de l'opérateur.
 *
 * Opérateur unique (ADR-007) : « administrateur » désigne `super_admin` (et
 * `system`, racine technique), pas une hiérarchie à plusieurs étages. Ces rôles
 * sont exemptés de la double validation des comptes (voir `createUser` et
 * `decideUser`) : dans une installation à opérateur unique, c'est la seule
 * façon pour l'administrateur de créer puis valider un compte — personne
 * d'autre n'a le droit de le faire à sa place.
 */
export async function isOperatorAdmin(actorId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n
          FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = ${actorId}::uuid
           AND r.code IN ('super_admin', 'system')`
  );
  return (rows.rows[0]?.n ?? 0) > 0;
}

export async function createUser(_actor: string, input: CreateUserInput): Promise<UserView> {
  const db = getDb();
  if (!input.phone && !input.email)
    throw new HttpError('Téléphone ou email requis.', 400, 'bad_request');
  let phone = input.phone;
  if (phone) {
    const normalized = normalizePhone(phone);
    if (!normalized)
      throw new HttpError(
        'Téléphone invalide : saisissez le numéro avec son indicatif.',
        400,
        'bad_request'
      );
    phone = normalized;
  }
  if (input.roleCodes.length === 0)
    throw new HttpError('Au moins un rôle requis.', 400, 'bad_request');
  const isInvite = !input.password || input.password.length === 0;
  if (!isInvite && input.password!.length < 8)
    throw new HttpError('Mot de passe : 8 caractères minimum.', 400, 'bad_request');
  const structure = await db
    .select({ id: structures.id })
    .from(structures)
    .where(eq(structures.id, input.structureId))
    .limit(1);
  if (!structure[0]) throw new HttpError('Structure introuvable.', 404, 'not_found');
  const roleRows = await db.select().from(roles);
  const roleByCode = new Map(roleRows.map(r => [r.code, r]));
  const missing = input.roleCodes.filter(c => !roleByCode.has(c));
  if (missing.length > 0)
    throw new HttpError(`Rôle(s) inconnu(s) : ${missing.join(', ')}`, 400, 'bad_request');
  await assertRoleAssignmentAllowed(_actor, db, input.roleCodes, roleByCode);
  let passwordHash: string;
  let inviteToken: string | null = null;
  let inviteExpiresAt: Date | null = null;
  if (isInvite) {
    passwordHash = DUMMY_HASH;
    inviteToken = randomBytes(32).toString('hex');
    inviteExpiresAt = new Date(Date.now() + INVITE_TTL_MS);
  } else {
    passwordHash = await hashPassword(input.password!);
  }
  // Statut initial. La double validation (BUG-3-002 / DG-06) s'applique aux
  // créateurs non-administrateurs : le compte attend alors une décision.
  //
  // L'administrateur de l'opérateur, lui, est exempté. Raison : opérateur
  // unique — aucun autre acteur n'a `utilisateurs.approuver`, donc un compte
  // qu'il crée resterait bloqué en `en_attente` indéfiniment (le garde-fou
  // « le créateur ne peut pas approuver son propre compte » s'appliquant à
  // lui aussi). Il est Root : il crée directement un compte actif, la
  // suppression physique restant interdite partout.
  const adminActor = await isOperatorAdmin(_actor);
  const initialStatus = adminActor ? 'actif' : 'en_attente';
  let inserted: { id: string }[];
  try {
    inserted = await db
      .insert(users)
      .values({
        structureId: input.structureId,
        level: 'operateur',
        email: input.email ?? null,
        phone,
        firstName: input.firstName,
        lastName: input.lastName,
        passwordHash,
        inviteToken,
        inviteExpiresAt,
        status: initialStatus,
        createdBy: _actor,
      })
      .returning({ id: users.id });
  } catch (err) {
    // Index uniques users_email_key / users_phone_key (migration 0065, V-10).
    if (isUniqueViolation(err)) {
      throw new HttpError('Un compte existe déjà avec cet email ou ce téléphone.', 409, 'conflict');
    }
    throw err;
  }
  await db
    .insert(userRoles)
    .values(input.roleCodes.map(c => ({ userId: inserted[0].id, roleId: roleByCode.get(c)!.id })));
  await auditWrite({
    action: isInvite ? 'portal.user_invited' : 'portal.user_created',
    entityType: 'users',
    entityId: inserted[0].id,
    after: {
      email: input.email ?? null,
      phone: input.phone,
      roles: input.roleCodes,
      invited: isInvite,
      status: initialStatus,
    },
  });

  // Notification au nouvel utilisateur (migration 0063) : c'est le seul moyen
  // qu'il a de connaître ses identifiants de connexion.
  //
  // N'ÉCHOUE PAS : un SMTP injoignable ne doit pas annuler un compte déjà
  // créé. L'erreur est journalisée et l'appelant reçoit quand même son 201.
  await notifyNewUser({
    userId: inserted[0].id,
    email: input.email ?? null,
    firstName: input.firstName,
    password: isInvite ? null : (input.password ?? null),
    inviteToken,
  }).catch((err: unknown) => {
    console.error(
      '[portal] email de création non envoyé :',
      err instanceof Error ? err.message : err
    );
  });

  return {
    id: inserted[0].id,
    email: input.email ?? null,
    phone: input.phone,
    firstName: input.firstName,
    lastName: input.lastName,
    structure: null,
    roles: input.roleCodes,
    status: initialStatus,
  };
}

export type UserLifecycleStatus = 'actif' | 'desactive';

/**
 * Envoie l'email de prise de contact au nouvel utilisateur (migration 0063).
 *
 * Deux variantes selon la façon dont le compte a été créé :
 *   - avec mot de passe → `compte_cree` : le compte est actif, on transmet
 *     l'identifiant et le mot de passe provisoire ;
 *   - sans mot de passe → `invitation` : on transmet le lien de définition
 *     (`/invite?token=…`, valable 7 jours — cf. `invite_expires_at`).
 *
 * Sans adresse email, rien n'est envoyé : le canal de repli du back-office est
 * le téléphone (l'admin le communique).
 */
async function notifyNewUser(input: {
  userId: string;
  email: string | null;
  firstName: string;
  password: string | null;
  inviteToken: string | null;
}): Promise<void> {
  if (!input.email) return;
  const isInvite = !input.password;
  if (isInvite && !input.inviteToken) return;

  await sendNotification({
    templateCode: isInvite ? 'invitation' : 'compte_cree',
    recipientType: 'user',
    recipientId: input.userId,
    contact: input.email,
    channel: 'email',
    context: {
      prenom: input.firstName,
      email: input.email,
      ...(input.password ? { mot_de_passe: input.password } : {}),
      lien: isInvite ? inviteUrl(input.inviteToken as string) : loginUrl(),
    },
  });
}

export async function setUserRoles(
  actor: string,
  userId: string,
  roleCodes: string[]
): Promise<UserView> {
  const db = getDb();
  const row = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
  if (!row[0]) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  if (roleCodes.length === 0) throw new HttpError('Au moins un rôle requis.', 400, 'bad_request');
  const roleRows = await db.select().from(roles);
  const roleByCode = new Map(roleRows.map(r => [r.code, r]));
  if (roleCodes.filter(c => !roleByCode.has(c)).length > 0)
    throw new HttpError('Rôle(s) inconnu(s).', 400, 'bad_request');
  await assertRoleAssignmentAllowed(actor, db, roleCodes, roleByCode);
  await db.delete(userRoles).where(eq(userRoles.userId, userId));
  await db
    .insert(userRoles)
    .values(roleCodes.map(c => ({ userId, roleId: roleByCode.get(c)!.id })));
  await auditWrite({
    action: 'portal.user_roles_updated',
    entityType: 'users',
    entityId: userId,
    after: { roles: roleCodes },
  });
  return {
    id: userId,
    email: null,
    phone: null,
    firstName: null,
    lastName: null,
    structure: null,
    roles: roleCodes,
    status: 'actif',
  };
}

export interface UpdateUserProfileInput {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
}
export async function updateUserProfile(
  _actor: string,
  userId: string,
  input: UpdateUserProfileInput
): Promise<UserView> {
  const db = getDb();
  const row = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!row[0]) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (input.firstName !== undefined) patch.firstName = input.firstName;
  if (input.lastName !== undefined) patch.lastName = input.lastName;
  if (input.email !== undefined) patch.email = input.email.toLowerCase().trim();
  if (input.phone !== undefined) {
    const normalized = input.phone ? normalizePhone(input.phone) : null;
    if (input.phone && !normalized)
      throw new HttpError(
        'Téléphone invalide : saisissez le numéro avec son indicatif.',
        400,
        'bad_request'
      );
    patch.phone = normalized ?? input.phone;
  }
  await db.update(users).set(patch).where(eq(users.id, userId));
  const full = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const uRoles = await db
    .select({ code: roles.code })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, userId));
  return {
    id: full[0].id,
    email: full[0].email,
    phone: full[0].phone,
    firstName: full[0].firstName,
    lastName: full[0].lastName,
    structure: null,
    roles: uRoles.map(x => x.code),
    status: full[0].status,
  };
}

/**
 * Change l'agence ou le siège de rattachement d'un utilisateur. La structure cible doit
 * être visible par l'acteur (périmètre RLS) et ouverte. Tracé dans l'audit avec l'ancienne
 * et la nouvelle structure.
 */
export async function setUserStructure(
  _actor: string,
  userId: string,
  structureId: string
): Promise<void> {
  const db = getDb();
  const row = await db
    .select({ id: users.id, structureId: users.structureId })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row[0]) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  const target = await db
    .select({ id: structures.id, deletedAt: structures.deletedAt })
    .from(structures)
    .where(eq(structures.id, structureId))
    .limit(1);
  if (!target[0]) throw new HttpError('Structure introuvable.', 404, 'not_found');
  if (target[0].deletedAt !== null)
    throw new HttpError(
      'Structure fermée : impossible d’y rattacher un utilisateur.',
      409,
      'structure_fermee'
    );
  if (!(await structureInScope(structureId)))
    throw new HttpError('Structure hors de votre périmètre de consultation.', 400, 'bad_request');
  if (row[0].structureId === structureId) return;
  await db.update(users).set({ structureId, updatedAt: new Date() }).where(eq(users.id, userId));
  await auditWrite({
    action: 'portal.user_structure_changed',
    entityType: 'users',
    entityId: userId,
    before: { structureId: row[0].structureId },
    after: { structureId },
  });
}

export async function setUserStatus(
  actor: string,
  userId: string,
  status: UserLifecycleStatus
): Promise<UserView> {
  const db = getDb();
  const row = await db
    .select({ id: users.id, status: users.status })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row[0]) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  if (row[0].id === actor)
    throw new HttpError('Impossible de désactiver son propre compte.', 400, 'bad_request');
  // BUG-3-002 : un compte en attente ne se bascule pas via le simple
  // interrupteur — il passe par la décision d'approbation (approve/reject).
  if (row[0].status === 'en_attente')
    throw new HttpError(
      "Compte en attente d'approbation : utilisez approve/reject (double validation).",
      409,
      'conflict'
    );
  // fin-C4 (phase 4) : un responsable ne peut pas être désactivé tant que des
  // sous-utilisateurs actifs restent rattachés — sans quoi leur chaîne de
  // délégation (fin-C2) pointerait vers un compte mort. Réaffectez-les
  // d'abord (setUserManager).
  if (status === 'desactive') {
    const directReports = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.managerId, userId), ne(users.status, 'desactive')));
    if (directReports.length > 0) {
      throw new HttpError(
        `Réaffectez d'abord ${directReports.length} sous-utilisateur(s) actif(s) rattaché(s) à ce compte.`,
        409,
        'conflict'
      );
    }
  }
  await db.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, userId));
  if (status === 'desactive') {
    // fin-C4 : révocation des sessions à la suspension — US-P-12 le documentait
    // déjà comme fait (revokeAllUserSessions existait), mais rien ne
    // l'appelait : un compte désactivé restait connecté jusqu'à expiration du
    // jeton.
    await revokeAllUserSessions(userId);
  }
  await auditWrite({
    action: 'portal.user_status_updated',
    entityType: 'users',
    entityId: userId,
    before: { status: row[0].status },
    after: { status },
  });
  return {
    id: userId,
    email: null,
    phone: null,
    firstName: null,
    lastName: null,
    structure: null,
    roles: [],
    status,
  };
}

// =============================================================================
// Sous-utilisateurs (fin-C1/C3/C4, phase 4) : rattachement par responsable
// (`users.manager_id`, migration 0104 — anti-cycle et profondeur maximale
// imposés en base par un trigger), équipe (directe + indirecte), réaffectation
// en lot.
// =============================================================================

export interface TeamMember {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  depth: number;
}

/** Rattache (ou détache, managerId = null) un utilisateur à un responsable. */
export async function setUserManager(
  _actor: string,
  userId: string,
  managerId: string | null
): Promise<void> {
  const db = getDb();
  if (managerId === userId) {
    throw new HttpError(
      'Un utilisateur ne peut pas être son propre responsable.',
      400,
      'bad_request'
    );
  }
  const target = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
  if (!target[0]) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  if (managerId) {
    const manager = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, managerId))
      .limit(1);
    if (!manager[0]) throw new HttpError('Responsable introuvable.', 404, 'not_found');
  }
  try {
    await db.update(users).set({ managerId, updatedAt: new Date() }).where(eq(users.id, userId));
  } catch (err) {
    // Garde SQL anti-cycle / profondeur maximale (migration 0104, trigger
    // app_users_manager_guard) : message déjà explicite, relayé en 409 plutôt
    // que de laisser remonter une erreur Postgres brute. Drizzle enveloppe
    // l'erreur Postgres originale dans `.cause` (DrizzleQueryError) — c'est
    // là, pas dans `.message` (qui ne contient que le texte de la requête),
    // que se trouve le message du trigger.
    const pgMessage =
      err instanceof Error && err.cause instanceof Error ? err.cause.message : undefined;
    if (pgMessage && /Cycle de rattachement|Profondeur de rattachement/.test(pgMessage)) {
      throw new HttpError(pgMessage, 409, 'conflict');
    }
    throw err;
  }
  await auditWrite({
    action: 'portal.user_manager_changed',
    entityType: 'users',
    entityId: userId,
    after: { managerId },
  });
}

/** Équipe d'un responsable — sous-utilisateurs directs ET indirects. */
export async function listTeam(managerId: string): Promise<TeamMember[]> {
  const db = getDb();
  const tree = await db.execute<{ user_id: string; depth: number }>(
    sql`SELECT user_id, depth FROM app_user_team(${managerId}::uuid)`
  );
  if (tree.rows.length === 0) return [];
  const ids = tree.rows.map(r => r.user_id);
  const depthById = new Map(tree.rows.map(r => [r.user_id, r.depth]));
  const members = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      phone: users.phone,
      status: users.status,
    })
    .from(users)
    .where(inArray(users.id, ids));
  return members.map(m => ({ ...m, depth: depthById.get(m.id) ?? 1 }));
}

/**
 * Réaffectation en lot (fin-C3/C4) : change le responsable de plusieurs
 * comptes en une fois (ex. départ d'un chef d'agence — réaffecter son équipe
 * avant de pouvoir le désactiver, cf. setUserStatus).
 */
export async function reassignTeam(
  actor: string,
  userIds: string[],
  newManagerId: string | null
): Promise<void> {
  for (const userId of userIds) {
    await setUserManager(actor, userId, newManagerId);
  }
}

// =============================================================================
// Workflow d'approbation (BUG-3-002 — DG-06) : toute création démarre en
// `en_attente` ; un porteur de `utilisateurs.approuver` distinct du créateur
// approuve (→ actif) ou refuse (→ refusee, motif obligatoire).
// =============================================================================

/** File d'attente d'approbation — comptes `en_attente` du tenant. */
export async function listPendingUsers(): Promise<UserView[]> {
  const db = getDb();
  const rows = await db.select().from(users).where(eq(users.status, 'en_attente'));
  const result: UserView[] = [];
  for (const r of rows) {
    const uRoles = await db
      .select({ code: roles.code })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(eq(userRoles.userId, r.id));
    const struct = r.structureId
      ? await db
          .select({ name: structures.name })
          .from(structures)
          .where(eq(structures.id, r.structureId))
          .limit(1)
      : [];
    result.push({
      id: r.id,
      email: r.email,
      phone: r.phone,
      firstName: r.firstName,
      lastName: r.lastName,
      structureId: r.structureId ?? null,
      structure: struct[0]?.name ?? null,
      roles: uRoles.map(x => x.code),
      status: r.status,
    });
  }
  return result;
}

export type UserDecision = 'actif' | 'refusee';

/** Décision d'approbation sur un compte `en_attente` (double validation). */
export async function decideUser(
  actor: string,
  userId: string,
  decision: UserDecision,
  motif?: string
): Promise<UserView> {
  const db = getDb();
  const row = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!row[0]) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  // Invariants de séparation des duties : on ne décide jamais de son propre
  // compte, et le créateur d'un compte ne peut pas l'approuver lui-même
  // (double validation DG-06 — le contrôle précède le test de statut).
  //
  // L'administrateur de l'opérateur est exempté du second garde-fou. Opérateur
  // unique : il est le seul porteur de `utilisateurs.approuver`, donc exiger
  // « quelqu'un d'autre » rendrait toute approbation impossible. Le premier
  // garde-fou reste : personne ne valide son propre compte.
  const adminActor = await isOperatorAdmin(actor);
  if (row[0].id === actor)
    throw new HttpError("Impossible d'approuver son propre compte.", 400, 'bad_request');
  if (row[0].createdBy === actor && !adminActor)
    throw new HttpError(
      'Le créateur du compte ne peut pas lui-même approuver ou refuser (double validation).',
      403,
      'forbidden'
    );
  if (row[0].status !== 'en_attente')
    throw new HttpError(
      `Ce compte n'est pas en attente d'approbation (statut : ${row[0].status}).`,
      409,
      'conflict'
    );
  const cleanMotif = motif?.trim() ?? '';
  if (decision === 'refusee' && cleanMotif.length === 0)
    throw new HttpError('Motif obligatoire en cas de refus.', 400, 'bad_request');

  await db
    .update(users)
    .set({
      status: decision,
      statusMotif: decision === 'refusee' ? cleanMotif : null,
      updatedAt: new Date(),
      updatedBy: actor,
    })
    .where(eq(users.id, userId));

  await auditWrite({
    action: decision === 'actif' ? 'portal.user_approved' : 'portal.user_rejected',
    entityType: 'users',
    entityId: userId,
    before: { status: 'en_attente' },
    after: { status: decision, motif: decision === 'refusee' ? cleanMotif : null },
  });

  // Notification au compte concerné (non bloquante — le canal de dev
  // journalise sur la console ; un échec provider ne doit pas annuler la
  // décision déjà tracée).
  try {
    const u = row[0];
    const contact = u.email ?? u.phone ?? u.id;
    await sendNotification({
      recipientType: 'user',
      recipientId: userId,
      contact,
      channel: u.email ? 'email' : 'sms',
      context: {
        message:
          decision === 'actif'
            ? `Bonjour ${u.firstName ?? ''}, votre compte Asuka est approuvé. Vous pouvez vous connecter.`
            : `Bonjour ${u.firstName ?? ''}, votre demande de compte Asuka a été refusée. Motif : ${cleanMotif}`,
      },
    });
  } catch (err) {
    console.error('[portal.decideUser] notification non envoyée :', err);
  }

  const uRoles = await db
    .select({ code: roles.code })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, userId));
  return {
    id: userId,
    email: row[0].email,
    phone: row[0].phone,
    firstName: row[0].firstName,
    lastName: row[0].lastName,
    structure: null,
    roles: uRoles.map(x => x.code),
    status: decision,
  };
}
