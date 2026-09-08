// Service Portail self-service opérateur (SP18 — US-P-12 → 14, 17, 18).
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { randomBytes } from 'crypto';

import { and, eq, sql } from 'drizzle-orm';

import { hashPassword } from '../auth/password.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { roles, structures, tenantFeatureFlags, tenants, userRoles, users } from '../db/schema.js';
import { HttpError } from '../http-errors.js';
import { sendNotification } from '../notifications/service.js';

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
  structure: string | null;
  roles: string[];
  status: string;
}

async function currentTenantId(): Promise<string> {
  const db = getDb();
  const row = (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`))
    .rows[0];
  if (!row?.id)
    throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');
  return row.id;
}

async function readConfig(): Promise<TenantConfig> {
  const db = getDb();
  const row = await db.select({ config: tenants.config }).from(tenants).limit(1);
  return (row[0]?.config ?? {}) as TenantConfig;
}

async function writeConfig(
  action: string,
  before: TenantConfig,
  after: TenantConfig
): Promise<void> {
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

export async function getPortal(): Promise<PortalView> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const [tenantRow, flagRows, kpiRows] = await Promise.all([
    db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
    db.select().from(tenantFeatureFlags).where(eq(tenantFeatureFlags.tenantId, tenantId)),
    db.execute<{ users: number; products: number; structures: number; contracts: number }>(
      sql`SELECT (SELECT count(*) FROM users WHERE tenant_id = app_current_tenant()) AS users, (SELECT count(*) FROM products WHERE tenant_id = app_current_tenant()) AS products, (SELECT count(*) FROM structures WHERE tenant_id = app_current_tenant()) AS structures, (SELECT count(*) FROM contracts WHERE tenant_id = app_current_tenant()) AS contracts`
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
export async function listFeatureFlags(): Promise<{ flagKey: string; enabled: boolean }[]> {
  const db = getDb();
  return db
    .select()
    .from(tenantFeatureFlags)
    .where(eq(tenantFeatureFlags.tenantId, await currentTenantId()));
}
export async function setFeatureFlag(
  actor: string,
  flagKey: string,
  enabled: boolean
): Promise<{ flagKey: string; enabled: boolean }> {
  if (!KNOWN_FLAGS.has(flagKey))
    throw new HttpError(`Feature flag inconnu : ${flagKey}`, 400, 'bad_request');
  const db = getDb();
  const tenantId = await currentTenantId();
  const before = await db
    .select()
    .from(tenantFeatureFlags)
    .where(eq(tenantFeatureFlags.tenantId, tenantId))
    .limit(1);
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
    after: { flagKey, enabled, previous: before[0]?.enabled ?? false },
  });
  return { flagKey, enabled };
}

export async function listUsers(): Promise<UserView[]> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const rows = await db.select().from(users).where(eq(users.tenantId, tenantId));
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

export async function createUser(_actor: string, input: CreateUserInput): Promise<UserView> {
  const db = getDb();
  const tenantId = await currentTenantId();
  if (!input.phone && !input.email)
    throw new HttpError('Téléphone ou email requis.', 400, 'bad_request');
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
  const roleRows = await db.select().from(roles).where(eq(roles.tenantId, tenantId));
  const roleByCode = new Map(roleRows.map(r => [r.code, r]));
  const missing = input.roleCodes.filter(c => !roleByCode.has(c));
  if (missing.length > 0)
    throw new HttpError(`Rôle(s) inconnu(s) : ${missing.join(', ')}`, 400, 'bad_request');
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
  // BUG-3-002 : toute création démarre en attente d'approbation (double
  // validation) — le compte ne devient actif qu'après décision d'un porteur
  // de `utilisateurs.approuver` distinct du créateur.
  const inserted = await db
    .insert(users)
    .values({
      tenantId,
      structureId: input.structureId,
      level: 'operateur',
      email: input.email ?? null,
      phone: input.phone,
      firstName: input.firstName,
      lastName: input.lastName,
      passwordHash,
      inviteToken,
      inviteExpiresAt,
      status: 'en_attente',
      createdBy: _actor,
    })
    .returning({ id: users.id });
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
      status: 'en_attente',
    },
  });
  return {
    id: inserted[0].id,
    email: input.email ?? null,
    phone: input.phone,
    firstName: input.firstName,
    lastName: input.lastName,
    structure: null,
    roles: input.roleCodes,
    status: 'en_attente',
  };
}

export type UserLifecycleStatus = 'actif' | 'desactive';

export async function setUserRoles(
  _actor: string,
  userId: string,
  roleCodes: string[]
): Promise<UserView> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const row = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
  if (!row[0]) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  if (roleCodes.length === 0) throw new HttpError('Au moins un rôle requis.', 400, 'bad_request');
  const roleRows = await db.select().from(roles).where(eq(roles.tenantId, tenantId));
  const roleByCode = new Map(roleRows.map(r => [r.code, r]));
  if (roleCodes.filter(c => !roleByCode.has(c)).length > 0)
    throw new HttpError('Rôle(s) inconnu(s).', 400, 'bad_request');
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
  if (input.phone !== undefined) patch.phone = input.phone;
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
  await db.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, userId));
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
// Workflow d'approbation (BUG-3-002 — DG-06) : toute création démarre en
// `en_attente` ; un porteur de `utilisateurs.approuver` distinct du créateur
// approuve (→ actif) ou refuse (→ refusee, motif obligatoire).
// =============================================================================

/** File d'attente d'approbation — comptes `en_attente` du tenant. */
export async function listPendingUsers(): Promise<UserView[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(users)
    .where(and(eq(users.tenantId, await currentTenantId()), eq(users.status, 'en_attente')));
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
  if (row[0].id === actor)
    throw new HttpError("Impossible d'approuver son propre compte.", 400, 'bad_request');
  if (row[0].createdBy === actor)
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
