// Service rôles & permissions (P4) — éditeur RBAC.
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { count, eq } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { rolePermissions, roles, userRoles } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

export interface RoleView {
  id: string;
  code: string;
  name: string;
  isTemplate: boolean;
  parentId: string | null;
  permissions: { module: string; action: string }[];
  members: number;
}

/**
 * Rôles racine : leur matrice est la référence de TOUS les autres rôles
 * (les rôles métier en héritent via `roles.parent_id`). Réécrire ou
 * supprimer leurs permissions porte atteinte à la fois au RBAC et à la
 * sécurité.
 *
 * Verrou CH-1 : ces deux opérations sont interdites depuis l'API, quelle
 * que soit la permission détenue. `removeRole` refusait déjà les rôles
 * `is_template` (or les deux le sont), mais `setPermissions` ne regardait
 * que l'existence du rôle — un caissier pouvait vider la matrice du
 * `super_admin` et se verrouiller dehors tout l'opérateur avec.
 */
const PROTECTED_ROLE_CODES = new Set(['super_admin', 'system']);

function assertNotProtected(role: { code: string; isTemplate: boolean }, action: string): void {
  if (PROTECTED_ROLE_CODES.has(role.code)) {
    throw new HttpError(
      `Le rôle « ${role.code} » est un rôle racine : ${action} est interdite.`,
      403,
      'forbidden'
    );
  }
}

// RG-Q5-CUMUL (plan-rg-decisions.md §5.4, phase 4) — garde-fou de séparation
// des tâches. actors.md §8.2 : « personne ne monte, n'approuve et ne
// décaisse un crédit seul ». Vérifié sur le cumul EFFECTIF d'un COMPTE
// (toutes ses permissions, tous rôles confondus) — pas sur un rôle isolé :
// le contournement le plus simple est d'assigner deux rôles complémentaires
// à un même compte plutôt que d'éditer un seul rôle. Appelé par
// portal/service.ts à la création et à la modification des rôles d'un
// utilisateur (decisions-phase4.md : l'emplacement suit explicitement
// plan-rg-decisions.md §5.9, « dans portal/service.ts, pas le contrôleur »).
//
// Portée volontairement plus étroite que la lecture littérale de §5.4
// (« deux permissions quelconques de la liste de six ») : `dg` cumule tout le
// cycle PAR CONSTRUCTION (décision de phase 1, seed 0012 — « DG : opérateur
// entier, seul porteur de l'éditeur RBAC ») et `chef_agence` cumule déjà
// `credits.decider` et `caisse.encaisser` dans la matrice livrée et testée
// depuis la phase 1. Élargir la règle à ces deux cas casserait un
// comportement déjà décidé et testé, sans décision produit nouvelle pour les
// séparer — documenté comme question ouverte dans decisions-phase4.md,
// plutôt que tranché unilatéralement ici. La règle ci-dessous cible le risque
// qu'actors.md §8.2 documente sans ambiguïté : la même personne qui MONTE un
// dossier de crédit ne doit pas pouvoir, en plus, le DÉCIDER, le DÉCAISSER ou
// le COMPTABILISER.
const CREDIT_CYCLE_INSTRUCTION = [
  { module: 'credits', action: 'creer' },
  { module: 'credits', action: 'evaluer' },
];
const CREDIT_CYCLE_GATEKEEPING = [
  { module: 'credits', action: 'decider' },
  { module: 'credits', action: 'octroyer' },
  { module: 'caisse', action: 'encaisser' },
  { module: 'comptabilite', action: 'executer' },
];

export function assertNoCreditCycleCumulation(
  permissions: { module: string; action: string }[]
): void {
  const has = (list: { module: string; action: string }[]): boolean =>
    list.some(c => permissions.some(p => p.module === c.module && p.action === c.action));
  if (has(CREDIT_CYCLE_INSTRUCTION) && has(CREDIT_CYCLE_GATEKEEPING)) {
    throw new HttpError(
      'Cumul interdit (RG-Q5-CUMUL) : un même compte ne peut pas à la fois instruire ' +
        '(credits.creer/evaluer) et décider, décaisser ou comptabiliser un crédit.',
      400,
      'bad_request'
    );
  }
}

export async function listRoles(): Promise<RoleView[]> {
  const db = getDb();
  const rows = await db.select().from(roles);
  const result: RoleView[] = [];
  for (const r of rows) {
    const perms = await db.select().from(rolePermissions).where(eq(rolePermissions.roleId, r.id));
    const mem = await db.select({ c: count() }).from(userRoles).where(eq(userRoles.roleId, r.id));
    result.push({
      id: r.id,
      code: r.code,
      name: r.name,
      isTemplate: r.isTemplate,
      parentId: r.parentId,
      permissions: perms,
      members: mem[0]?.c ?? 0,
    });
  }
  return result;
}

export async function createRole(input: {
  code: string;
  name: string;
}): Promise<{ id: string; code: string; name: string }> {
  const db = getDb();
  const code = input.code.trim().toLowerCase();
  const name = input.name.trim();
  const existing = await db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.code, code))
    .limit(1);
  if (existing[0]) throw new HttpError(`Code rôle déjà utilisé : ${code}`, 409, 'conflict');
  const created = await db
    .insert(roles)
    .values({ code, name, isTemplate: false })
    .returning({ id: roles.id });
  await auditWrite({
    action: 'roles.created',
    entityType: 'roles',
    entityId: created[0].id,
    after: { code, name },
  });
  return { id: created[0].id, code, name };
}

export async function renameRole(roleId: string, name: string): Promise<void> {
  const db = getDb();
  const current = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
  if (!current[0]) throw new HttpError('Rôle introuvable.', 404, 'not_found');
  assertNotProtected(current[0], 'la renomination');
  await db.update(roles).set({ name }).where(eq(roles.id, roleId));
  await auditWrite({
    action: 'roles.renamed',
    entityType: 'roles',
    entityId: roleId,
    before: { name: current[0].name },
    after: { name },
  });
}

export async function setPermissions(
  roleId: string,
  permissions: { module: string; action: string }[]
): Promise<number> {
  const db = getDb();
  const role = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
  if (!role[0]) throw new HttpError('Rôle introuvable.', 404, 'not_found');
  assertNotProtected(role[0], 'la réécriture des permissions');
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  if (permissions.length > 0) {
    await db
      .insert(rolePermissions)
      .values(permissions.map(p => ({ roleId, module: p.module, action: p.action })));
  }
  await auditWrite({
    action: 'roles.permissions_updated',
    entityType: 'roles',
    entityId: roleId,
    after: { count: permissions.length },
  });
  return permissions.length;
}

export async function removeRole(roleId: string): Promise<void> {
  const db = getDb();
  const role = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
  if (!role[0]) throw new HttpError('Rôle introuvable.', 404, 'not_found');
  assertNotProtected(role[0], 'la suppression');
  if (role[0].isTemplate)
    throw new HttpError('Les rôles template ne peuvent pas être supprimés.', 400, 'bad_request');
  const mem = await db.select({ c: count() }).from(userRoles).where(eq(userRoles.roleId, roleId));
  if ((mem[0]?.c ?? 0) > 0)
    throw new HttpError('Rôle encore rattaché à des utilisateurs.', 400, 'bad_request');
  await db.delete(roles).where(eq(roles.id, roleId));
  await auditWrite({
    action: 'roles.deleted',
    entityType: 'roles',
    entityId: roleId,
    before: { code: role[0].code, name: role[0].name },
  });
}
