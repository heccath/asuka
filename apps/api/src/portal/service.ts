// Service Portail self-service opérateur (SP18 — US-P-12 → 14, 17, 18).
// HYBRIDE Drizzle/Prisma : Prisma pour le CRUD, Drizzle pour les SQL functions RLS.
import { randomBytes } from 'crypto';

import { sql } from 'drizzle-orm';

import { hashPassword } from '../auth/password.js';
import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';
import { HttpError } from '../http-errors.js';

export interface TenantConfig { branding?: Record<string, unknown>; settings?: Record<string, unknown>; billing?: Record<string, unknown>; [key: string]: unknown; }
export interface PortalView { tenant: { code: string; name: string; country: string; currency: string; status: string; config: TenantConfig }; features: { flagKey: string; enabled: boolean }[]; kpis: { users: number; products: number; structures: number; contracts: number }; }
export interface UserView { id: string; email: string | null; phone: string | null; firstName: string | null; lastName: string | null; structure: string | null; roles: string[]; status: string; }

async function currentTenantId(): Promise<string> {
  const db = getDb();
  const row = (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)).rows[0];
  if (!row?.id) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');
  return row.id;
}

async function readConfig(): Promise<TenantConfig> {
  const prisma = getPrisma();
  const row = await prisma.tenant.findFirst({ select: { config: true } });
  return (row?.config ?? {}) as TenantConfig;
}

async function writeConfig(_actor: string, action: string, before: TenantConfig, after: TenantConfig): Promise<void> {
  const prisma = getPrisma();
  const tenantId = await currentTenantId();
  await prisma.tenant.update({ where: { id: tenantId }, data: { config: after as never, updatedAt: new Date() } });
  await auditWrite({ action, entityType: 'tenants', entityId: tenantId, before: before as unknown as Record<string, unknown>, after: after as unknown as Record<string, unknown> });
}

export async function getPortal(): Promise<PortalView> {
  const prisma = getPrisma();
  const db = getDb();
  const tenantId = await currentTenantId();
  const [tenantRow, flagRows, kpiRows] = await Promise.all([
    prisma.tenant.findFirst({ where: { id: tenantId }, select: { code: true, name: true, country: true, baseCurrency: true, status: true, config: true } }),
    prisma.tenantFeatureFlag.findMany({ where: { tenantId }, select: { flagKey: true, enabled: true }, orderBy: { flagKey: 'asc' } }),
    db.execute<{ users: number; products: number; structures: number; contracts: number }>(sql`SELECT (SELECT count(*) FROM users WHERE tenant_id = app_current_tenant()) AS users, (SELECT count(*) FROM products WHERE tenant_id = app_current_tenant()) AS products, (SELECT count(*) FROM structures WHERE tenant_id = app_current_tenant()) AS structures, (SELECT count(*) FROM contracts WHERE tenant_id = app_current_tenant()) AS contracts`),
  ]);
  const k = kpiRows.rows[0] ?? { users: 0, products: 0, structures: 0, contracts: 0 };
  return { tenant: { code: tenantRow?.code ?? '', name: tenantRow?.name ?? '', country: tenantRow?.country ?? '', currency: tenantRow?.baseCurrency ?? '', status: tenantRow?.status ?? '', config: (tenantRow?.config ?? {}) as TenantConfig }, features: flagRows.map(f => ({ flagKey: f.flagKey, enabled: f.enabled })), kpis: { users: Number(k.users ?? 0), products: Number(k.products ?? 0), structures: Number(k.structures ?? 0), contracts: Number(k.contracts ?? 0) } };
}

export interface BrandingInput { displayName?: string; logoUrl?: string; primaryColor?: string; secondaryColor?: string; }
export async function updateBranding(actor: string, input: BrandingInput): Promise<TenantConfig> { const before = await readConfig(); const after = { ...before, branding: { ...(before.branding ?? {}), ...input } }; await writeConfig(actor, 'portal.branding_updated', before, after); return after; }

export interface SettingsInput { currencies?: string[]; languages?: string[]; rules?: Record<string, unknown>; }
export async function updateSettings(actor: string, input: SettingsInput): Promise<TenantConfig> { const before = await readConfig(); const after = { ...before, settings: { ...(before.settings ?? {}), ...input } }; await writeConfig(actor, 'portal.settings_updated', before, after); return after; }

const KNOWN_FLAGS = new Set(['multi_devises', 'multi_langues', 'epargne_en_ligne', 'tontine', 'mobile_money', 'comptabilite_auto', 'reporting_avance']);
export async function listFeatureFlags(): Promise<{ flagKey: string; enabled: boolean }[]> { const prisma = getPrisma(); return (await prisma.tenantFeatureFlag.findMany({ select: { flagKey: true, enabled: true }, orderBy: { flagKey: 'asc' } })).map(r => ({ flagKey: r.flagKey, enabled: r.enabled })); }
export async function setFeatureFlag(actor: string, flagKey: string, enabled: boolean): Promise<{ flagKey: string; enabled: boolean }> {
  if (!KNOWN_FLAGS.has(flagKey)) throw new HttpError(`Feature flag inconnu : ${flagKey}`, 400, 'bad_request');
  const prisma = getPrisma(); const tenantId = await currentTenantId();
  const before = await prisma.tenantFeatureFlag.findUnique({ where: { tenantId_flagKey: { tenantId, flagKey } }, select: { enabled: true } });
  await prisma.tenantFeatureFlag.upsert({ where: { tenantId_flagKey: { tenantId, flagKey } }, create: { tenantId, flagKey, enabled, updatedBy: actor }, update: { enabled, updatedBy: actor } });
  await auditWrite({ action: 'portal.feature_flag_updated', entityType: 'tenant_feature_flags', after: { flagKey, enabled, previous: before?.enabled ?? false } });
  return { flagKey, enabled };
}

export async function listUsers(): Promise<UserView[]> {
  const prisma = getPrisma();
  const tenantId = await currentTenantId();
  const rows = await prisma.user.findMany({ where: { tenantId }, include: { structure: { select: { name: true } }, userRoles: { include: { role: { select: { code: true } } } } }, orderBy: { createdAt: 'asc' } });
  const byId = new Map<string, UserView>();
  for (const r of rows) { const cur = byId.get(r.id) ?? { id: r.id, email: r.email, phone: r.phone, firstName: r.firstName, lastName: r.lastName, structure: r.structure?.name ?? null, roles: [] as string[], status: r.status }; for (const ur of r.userRoles) cur.roles.push(ur.role.code); byId.set(r.id, cur); }
  return [...byId.values()];
}

export interface CreateUserInput { email?: string; phone: string; firstName?: string; lastName?: string; password?: string; structureId: string; roleCodes: string[]; }
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DUMMY_HASH = '$2a$12$invalidplaceholder0000000000000000000000000000000';

export async function createUser(_actor: string, input: CreateUserInput): Promise<UserView> {
  const prisma = getPrisma(); const tenantId = await currentTenantId();
  if (!input.phone && !input.email) throw new HttpError('Téléphone ou email requis.', 400, 'bad_request');
  if (input.roleCodes.length === 0) throw new HttpError('Au moins un rôle requis.', 400, 'bad_request');
  const isInvite = !input.password || input.password.length === 0;
  if (!isInvite && input.password!.length < 8) throw new HttpError('Mot de passe : 8 caractères minimum.', 400, 'bad_request');
  const structure = await prisma.structure.findFirst({ where: { id: input.structureId }, select: { id: true } });
  if (!structure) throw new HttpError('Structure introuvable.', 404, 'not_found');
  const roleRows = await prisma.role.findMany({ where: { tenantId, code: { in: input.roleCodes } }, select: { id: true, code: true } });
  const foundCodes = new Set(roleRows.map(r => r.code));
  const missing = input.roleCodes.filter(c => !foundCodes.has(c));
  if (missing.length > 0) throw new HttpError(`Rôle(s) inconnu(s) : ${missing.join(', ')}`, 400, 'bad_request');
  let passwordHash: string; let inviteToken: string | null = null; let inviteExpiresAt: Date | null = null;
  if (isInvite) { passwordHash = DUMMY_HASH; inviteToken = randomBytes(32).toString('hex'); inviteExpiresAt = new Date(Date.now() + INVITE_TTL_MS); } else { passwordHash = await hashPassword(input.password!); }
  const inserted = await prisma.user.create({ data: { tenantId, structureId: input.structureId, level: 'operateur', email: input.email ?? null, phone: input.phone, firstName: input.firstName ?? null, lastName: input.lastName ?? null, passwordHash, inviteToken, inviteExpiresAt, status: 'actif' }, select: { id: true } });
  await prisma.userRole.createMany({ data: roleRows.map(role => ({ userId: inserted.id, roleId: role.id })) });
  await auditWrite({ action: isInvite ? 'portal.user_invited' : 'portal.user_created', entityType: 'users', entityId: inserted.id, after: { email: input.email ?? null, phone: input.phone, roles: input.roleCodes, invited: isInvite } });
  if (isInvite) console.log(`[INVITE] ${input.email ?? input.phone} : /invite?token=${inviteToken}`);
  return { id: inserted.id, email: input.email ?? null, phone: input.phone, firstName: input.firstName ?? null, lastName: input.lastName ?? null, structure: null, roles: input.roleCodes, status: 'actif' };
}

export type UserLifecycleStatus = 'actif' | 'desactive';

export async function setUserRoles(actor: string, userId: string, roleCodes: string[]): Promise<UserView> {
  const prisma = getPrisma(); const tenantId = await currentTenantId();
  const row = await prisma.user.findFirst({ where: { id: userId }, select: { id: true } });
  if (!row) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  if (roleCodes.length === 0) throw new HttpError('Au moins un rôle requis.', 400, 'bad_request');
  const roleRows = await prisma.role.findMany({ where: { tenantId, code: { in: roleCodes } }, select: { id: true, code: true } });
  const foundCodes = new Set(roleRows.map(r => r.code));
  if (roleCodes.filter(c => !foundCodes.has(c)).length > 0) throw new HttpError('Rôle(s) inconnu(s).', 400, 'bad_request');
  const beforeRoles = await prisma.userRole.findMany({ where: { userId }, include: { role: { select: { code: true } } } });
  await prisma.$transaction([prisma.userRole.deleteMany({ where: { userId } }), prisma.userRole.createMany({ data: roleRows.map(r => ({ userId, roleId: r.id })) })]);
  await auditWrite({ action: 'portal.user_roles_updated', entityType: 'users', entityId: userId, before: { roles: beforeRoles.map(ur => ur.role.code) }, after: { roles: roleCodes } });
  void actor;
  const updated = await prisma.user.findFirst({ where: { id: userId }, select: { firstName: true, lastName: true } });
  return { id: userId, email: null, phone: null, firstName: updated?.firstName ?? null, lastName: updated?.lastName ?? null, structure: null, roles: roleCodes, status: 'actif' };
}

export interface UpdateUserProfileInput { firstName?: string; lastName?: string; email?: string; phone?: string; }
export async function updateUserProfile(actor: string, userId: string, input: UpdateUserProfileInput): Promise<UserView> {
  const prisma = getPrisma();
  const row = await prisma.user.findFirst({ where: { id: userId }, select: { id: true, email: true, phone: true } });
  if (!row) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  if (input.email && input.email.includes('@')) { const dup = await prisma.user.findFirst({ where: { email: input.email.toLowerCase().trim() }, select: { id: true } }); if (dup && dup.id !== userId) throw new HttpError('Email déjà utilisé.', 409, 'conflict'); }
  const before = { email: row.email, phone: row.phone };
  await prisma.user.update({ where: { id: userId }, data: { ...(input.firstName !== undefined && { firstName: input.firstName }), ...(input.lastName !== undefined && { lastName: input.lastName }), ...(input.email !== undefined && { email: input.email.toLowerCase().trim() }), ...(input.phone !== undefined && { phone: input.phone }), updatedAt: new Date() } });
  await auditWrite({ action: 'portal.user_profile_updated', entityType: 'users', entityId: userId, before: before as unknown as Record<string, unknown>, after: { email: input.email ?? row.email, phone: input.phone ?? row.phone } });
  const full = await prisma.user.findFirst({ where: { id: userId }, select: { id: true, email: true, phone: true, firstName: true, lastName: true, status: true, structure: { select: { name: true } } } });
  const roles = await prisma.userRole.findMany({ where: { userId }, include: { role: { select: { code: true } } } });
  void actor;
  return { id: full!.id, email: full!.email, phone: full!.phone, firstName: full!.firstName, lastName: full!.lastName, structure: full!.structure?.name ?? null, roles: roles.map(ur => ur.role.code), status: full!.status };
}

export async function setUserStatus(actor: string, userId: string, status: UserLifecycleStatus): Promise<UserView> {
  const prisma = getPrisma();
  const row = await prisma.user.findFirst({ where: { id: userId }, select: { id: true, status: true } });
  if (!row) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  if (row.id === actor) throw new HttpError('Impossible de désactiver son propre compte.', 400, 'bad_request');
  await prisma.user.update({ where: { id: userId }, data: { status, updatedAt: new Date() } });
  await auditWrite({ action: 'portal.user_status_updated', entityType: 'users', entityId: userId, before: { status: row.status }, after: { status } });
  const updated = await prisma.user.findFirst({ where: { id: userId }, select: { firstName: true, lastName: true } });
  return { id: userId, email: null, phone: null, firstName: updated?.firstName ?? null, lastName: updated?.lastName ?? null, structure: null, roles: [], status };
}
