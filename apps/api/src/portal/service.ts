// Service Portail self-service opérateur (SP18 — US-P-12 → 14, 17, 18) :
//  - vue opérateur (US-P-18) : état du tenant + KPI d'usage ;
//  - branding (US-P-13) : tenants.config.branding — white-label appliqué à
//    l'exécution (multi-tenant.md §4) ;
//  - paramètres (US-P-14) : tenants.config.settings (devises, langues, règles) —
//    l'ancienne valeur reste consultable via l'audit (before/after) ;
//  - feature flags (US-P-17) : tenant_feature_flags — activation sans code ;
//  - utilisateurs (US-P-12) : création avec rôles, désactivation (sessions
//    révoquées via le statut), historique conservé (audit).
// Toutes les requêtes sont scopées par la RLS du tenant courant (getDb).
//
// NOTE : ce service utilise Drizzle (getDb) car il est entièrement tenant-scopé.
// Le RLS est posé sur le PoolClient via le middleware tenant ; Prisma utilise
// son propre pool qui n'a pas ce contexte. La migration Prisma pour les
// services tenant-scopés nécessite un partage de connexion (ex. @prisma/adapter-pg).
import { randomBytes } from 'crypto';

import { and, eq, inArray, sql } from 'drizzle-orm';

import { hashPassword } from '../auth/password.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { roles, structures, tenantFeatureFlags, tenants, userRoles, users } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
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
  kpis: {
    users: number;
    products: number;
    structures: number;
    contracts: number;
  };
}

export interface UserView {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  structure: string | null;
  roles: string[];
  status: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
async function currentTenantId(): Promise<string> {
  const db = getDb();
  const row = (
    await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
  ).rows[0];
  if (!row?.id) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');
  return row.id;
}

/** Lit la config du tenant courant (ligne scopée RLS). */
async function readConfig(): Promise<TenantConfig> {
  const db = getDb();
  const row = await db
    .select({ config: tenants.config })
    .from(tenants)
    .limit(1)
    .then(r => r[0]);
  return (row?.config ?? {}) as TenantConfig;
}

/** Écrit la config complète + trace (before/after) dans l'audit. */
async function writeConfig(_actor: string, action: string, before: TenantConfig, after: TenantConfig): Promise<void> {
  const db = getDb();
  const tenantId = await currentTenantId();
  await db
    .update(tenants)
    .set({ config: after, updatedAt: new Date() })
    .where(eq(tenants.id, tenantId));
  await auditWrite({
    action,
    entityType: 'tenants',
    entityId: tenantId,
    before: before as unknown as Record<string, unknown>,
    after: after as unknown as Record<string, unknown>,
  });
}

// ---------------------------------------------------------------------------
// Vue opérateur (US-P-18)
// ---------------------------------------------------------------------------
export async function getPortal(): Promise<PortalView> {
  const db = getDb();

  const [tenantRow, flagRows, kpiRows] = await Promise.all([
    db
      .select({
        code: tenants.code,
        name: tenants.name,
        country: tenants.country,
        currency: tenants.baseCurrency,
        status: tenants.status,
        config: tenants.config,
      })
      .from(tenants)
      .limit(1)
      .then(r => r[0]),
    db
      .select({ flagKey: tenantFeatureFlags.flagKey, enabled: tenantFeatureFlags.enabled })
      .from(tenantFeatureFlags)
      .orderBy(tenantFeatureFlags.flagKey),
    db.execute<{ users: number; products: number; structures: number; contracts: number }>(sql`
      SELECT
        (SELECT count(*) FROM users WHERE tenant_id = app_current_tenant()) AS users,
        (SELECT count(*) FROM products WHERE tenant_id = app_current_tenant()) AS products,
        (SELECT count(*) FROM structures WHERE tenant_id = app_current_tenant()) AS structures,
        (SELECT count(*) FROM contracts WHERE tenant_id = app_current_tenant()) AS contracts
    `),
  ]);

  const k = kpiRows.rows[0] ?? { users: 0, products: 0, structures: 0, contracts: 0 };
  return {
    tenant: {
      code: tenantRow?.code ?? '',
      name: tenantRow?.name ?? '',
      country: tenantRow?.country ?? '',
      currency: tenantRow?.currency ?? '',
      status: tenantRow?.status ?? '',
      config: (tenantRow?.config ?? {}) as TenantConfig,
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

// ---------------------------------------------------------------------------
// Branding (US-P-13)
// ---------------------------------------------------------------------------
export interface BrandingInput {
  displayName?: string;
  logoUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
}

export async function updateBranding(actor: string, input: BrandingInput): Promise<TenantConfig> {
  const before = await readConfig();
  const branding = { ...(before.branding ?? {}), ...input };
  const after = { ...before, branding };
  await writeConfig(actor, 'portal.branding_updated', before, after);
  return after;
}

// ---------------------------------------------------------------------------
// Paramètres (US-P-14)
// ---------------------------------------------------------------------------
export interface SettingsInput {
  currencies?: string[];
  languages?: string[];
  rules?: Record<string, unknown>;
}

export async function updateSettings(actor: string, input: SettingsInput): Promise<TenantConfig> {
  const before = await readConfig();
  const settings = { ...(before.settings ?? {}), ...input };
  const after = { ...before, settings };
  await writeConfig(actor, 'portal.settings_updated', before, after);
  return after;
}

// ---------------------------------------------------------------------------
// Feature flags (US-P-17)
// ---------------------------------------------------------------------------
const KNOWN_FLAGS = new Set([
  'multi_devises',
  'multi_langues',
  'epargne_en_ligne',
  'tontine',
  'mobile_money',
  'comptabilite_auto',
  'reporting_avance',
]);

export async function listFeatureFlags(): Promise<{ flagKey: string; enabled: boolean }[]> {
  const db = getDb();
  const rows = await db
    .select({ flagKey: tenantFeatureFlags.flagKey, enabled: tenantFeatureFlags.enabled })
    .from(tenantFeatureFlags)
    .orderBy(tenantFeatureFlags.flagKey);
  return rows.map(r => ({ flagKey: r.flagKey, enabled: r.enabled }));
}

export async function setFeatureFlag(actor: string, flagKey: string, enabled: boolean): Promise<{ flagKey: string; enabled: boolean }> {
  if (!KNOWN_FLAGS.has(flagKey)) {
    throw new HttpError(`Feature flag inconnu : ${flagKey}`, 400, 'bad_request');
  }
  const db = getDb();
  const tenantId = await currentTenantId();
  const before = await db
    .select({ enabled: tenantFeatureFlags.enabled })
    .from(tenantFeatureFlags)
    .where(and(eq(tenantFeatureFlags.tenantId, tenantId), eq(tenantFeatureFlags.flagKey, flagKey)))
    .limit(1)
    .then(r => r[0]);

  await db
    .insert(tenantFeatureFlags)
    .values({ tenantId, flagKey, enabled, updatedBy: actor })
    .onConflictDoUpdate({
      target: [tenantFeatureFlags.tenantId, tenantFeatureFlags.flagKey],
      set: { enabled, updatedBy: actor },
    });

  await auditWrite({
    action: 'portal.feature_flag_updated',
    entityType: 'tenant_feature_flags',
    after: { flagKey, enabled, previous: before?.enabled ?? false },
  });

  return { flagKey, enabled };
}

// ---------------------------------------------------------------------------
// Utilisateurs (US-P-12)
// ---------------------------------------------------------------------------
export async function listUsers(): Promise<UserView[]> {
  const db = getDb();
  const rows = await db      .select({
      id: users.id,
      email: users.email,
      phone: users.phone,
      firstName: users.firstName,
      lastName: users.lastName,
      status: users.status,
      structureName: structures.name,
      roleCode: roles.code,
    })
    .from(users)
    .leftJoin(structures, eq(structures.id, users.structureId))
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .leftJoin(roles, eq(roles.id, userRoles.roleId))
    .orderBy(users.createdAt);

  const byId = new Map<string, UserView>();
  for (const r of rows) {
    const cur =
      byId.get(r.id) ??
      ({
        id: r.id,
        email: r.email,
        phone: r.phone,
        firstName: r.firstName,
        lastName: r.lastName,
        structure: r.structureName,
        roles: [],
        status: r.status,
      } satisfies UserView);
    if (r.roleCode) cur.roles.push(r.roleCode);
    byId.set(r.id, cur);
  }
  return [...byId.values()];
}

export interface CreateUserInput {
  email?: string;
  phone: string;
  firstName?: string;
  lastName?: string;
  password?: string;
  structureId: string;
  roleCodes: string[];
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours
const DUMMY_HASH = '$2a$12$invalidplaceholder0000000000000000000000000000000';

export async function createUser(_actor: string, input: CreateUserInput): Promise<UserView> {
  const db = getDb();
  const tenantId = await currentTenantId();

  if (!input.phone && !input.email) {
    throw new HttpError('Téléphone ou email requis.', 400, 'bad_request');
  }
  if (input.roleCodes.length === 0) {
    throw new HttpError('Au moins un rôle requis.', 400, 'bad_request');
  }

  const isInvite = !input.password || input.password.length === 0;
  if (!isInvite && input.password!.length < 8) {
    throw new HttpError('Mot de passe : 8 caractères minimum.', 400, 'bad_request');
  }

  // Structure du tenant courant (RLS) — sinon FK ou cross-tenant.
  const structure = await db
    .select({ id: structures.id })
    .from(structures)
    .where(eq(structures.id, input.structureId))
    .limit(1)
    .then(r => r[0]);
  if (!structure) throw new HttpError('Structure introuvable.', 404, 'not_found');

  // Rôles du tenant courant uniquement (les templates plateforme, tenant_id NULL,
  // sont visibles en lecture mais copiés par l'opérateur via US-P-05 — on ne les
  // assigne pas directement).
  const roleRows = await db
    .select({ id: roles.id, code: roles.code })
    .from(roles)
    .where(and(eq(roles.tenantId, tenantId), inArray(roles.code, input.roleCodes)))
    .then(r => r);
  const foundCodes = new Set(roleRows.map(r => r.code));
  const missing = input.roleCodes.filter(c => !foundCodes.has(c));
  if (missing.length > 0) {
    throw new HttpError(`Rôle(s) inconnu(s) : ${missing.join(', ')}`, 400, 'bad_request');
  }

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

  const inserted = await db
    .insert(users)
    .values({
      tenantId,
      structureId: input.structureId,
      level: 'operateur',
      email: input.email ?? null,
      phone: input.phone,
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      passwordHash,
      inviteToken,
      inviteExpiresAt,
      status: 'actif',
    })
    .returning({ id: users.id });

  await db.insert(userRoles).values(
    roleRows.map(role => ({ userId: inserted[0].id, roleId: role.id }))
  );

  await auditWrite({
    action: isInvite ? 'portal.user_invited' : 'portal.user_created',
    entityType: 'users',
    entityId: inserted[0].id,
    after: { email: input.email ?? null, phone: input.phone, roles: input.roleCodes, invited: isInvite },
  });

  // TODO: envoyer l'email d'invitation (pour l'instant log console)
  if (isInvite) {
    const recipient = input.email ?? input.phone;
    console.log(`[INVITE] Lien d'invitation pour ${recipient} : /invite?token=${inviteToken}`);
  }

  return {
    id: inserted[0].id,
    email: input.email ?? null,
    phone: input.phone,
    firstName: input.firstName ?? null,
    lastName: input.lastName ?? null,
    structure: null,
    roles: input.roleCodes,
    status: 'actif',
  };
}

export type UserLifecycleStatus = 'actif' | 'desactive';

/** Remplace les rôles d'un utilisateur (US-P-12, test direction) — le
 *  rattachement à l'agence reste géré par POST /api/v1/structures/:id/members. */
export async function setUserRoles(
  actor: string,
  userId: string,
  roleCodes: string[]
): Promise<UserView> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const row = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
    .then(r => r[0]);
  if (!row) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  if (roleCodes.length === 0) {
    throw new HttpError('Au moins un rôle requis.', 400, 'bad_request');
  }

  const roleRows = await db
    .select({ id: roles.id, code: roles.code })
    .from(roles)
    .where(and(eq(roles.tenantId, tenantId), inArray(roles.code, roleCodes)));
  const foundCodes = new Set(roleRows.map(r => r.code));
  const missing = roleCodes.filter(c => !foundCodes.has(c));
  if (missing.length > 0) {
    throw new HttpError(`Rôle(s) inconnu(s) : ${missing.join(', ')}`, 400, 'bad_request');
  }

  const before = await db
    .select({ code: roles.code })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(eq(userRoles.userId, userId));

  await db.delete(userRoles).where(eq(userRoles.userId, userId));
  await db.insert(userRoles).values(roleRows.map(role => ({ userId, roleId: role.id })));

  await auditWrite({
    action: 'portal.user_roles_updated',
    entityType: 'users',
    entityId: userId,
    before: { roles: before.map(r => r.code) },
    after: { roles: roleCodes },
  });

  void actor;
  const updated = await db.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, userId)).limit(1).then(r => r[0]);
  return { id: userId, email: null, phone: null, firstName: updated?.firstName ?? null, lastName: updated?.lastName ?? null, structure: null, roles: roleCodes, status: 'actif' };
}

// --- Mise à jour du profil (nom, prénoms, email, téléphone) ----------------
export interface UpdateUserProfileInput {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
}

export async function updateUserProfile(
  actor: string,
  userId: string,
  input: UpdateUserProfileInput
): Promise<UserView> {
  const db = getDb();
  const row = await db
    .select({ id: users.id, email: users.email, phone: users.phone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
    .then(r => r[0]);
  if (!row) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');

  if (input.email && input.email.includes('@')) {
    const dup = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email.toLowerCase().trim()))
      .limit(1)
      .then(r => r[0]);
    if (dup && dup.id !== userId) {
      throw new HttpError('Cet email est déjà utilisé par un autre compte.', 409, 'conflict');
    }
  }

  const before = { email: row.email, phone: row.phone };
  await db
    .update(users)
    .set({
      firstName: input.firstName !== undefined ? input.firstName : undefined,
      lastName: input.lastName !== undefined ? input.lastName : undefined,
      email: input.email !== undefined ? input.email.toLowerCase().trim() : undefined,
      phone: input.phone !== undefined ? input.phone : undefined,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));

  await auditWrite({
    action: 'portal.user_profile_updated',
    entityType: 'users',
    entityId: userId,
    before: before as unknown as Record<string, unknown>,
    after: { email: input.email ?? row.email, phone: input.phone ?? row.phone },
  });

  const full = await db
    .select({
      id: users.id,
      email: users.email,
      phone: users.phone,
      firstName: users.firstName,
      lastName: users.lastName,
      status: users.status,
      structureName: structures.name,
    })
    .from(users)
    .leftJoin(structures, eq(structures.id, users.structureId))
    .where(eq(users.id, userId))
    .limit(1)
    .then(r => r[0]);

  const roleCodes = await db
    .select({ code: roles.code })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(eq(userRoles.userId, userId));

  void actor;
  return {
    id: full.id,
    email: full.email,
    phone: full.phone,
    firstName: full.firstName,
    lastName: full.lastName,
    structure: full.structureName,
    roles: roleCodes.map(r => r.code),
    status: full.status,
  };
}

export async function setUserStatus(actor: string, userId: string, status: UserLifecycleStatus): Promise<UserView> {
  const db = getDb();
  const row = await db
    .select({ id: users.id, status: users.status })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
    .then(r => r[0]);
  if (!row) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  if (row.id === actor) {
    throw new HttpError('Impossible de désactiver son propre compte.', 400, 'bad_request');
  }

  await db.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, userId));
  await auditWrite({
    action: 'portal.user_status_updated',
    entityType: 'users',
    entityId: userId,
    before: { status: row.status },
    after: { status },
  });

  const updated = await db.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, userId)).limit(1).then(r => r[0]);
  return { id: userId, email: null, phone: null, firstName: updated?.firstName ?? null, lastName: updated?.lastName ?? null, structure: null, roles: [], status };
}
