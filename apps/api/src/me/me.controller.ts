// Controller « moi » (SP21, ADR-006) — reproduit routes/me.ts : profil de
// l'utilisateur connecté + permissions effectives + menu dynamique (actors.md
// §6.1 — le menu est un reflet SERVEUR des permissions).
//
// NOTE : ce controller utilise Drizzle (getDb) car il est entièrement tenant-scopé.
// Le RLS est posé sur le PoolClient via le middleware tenant ; Prisma utilise
// son propre pool qui n'a pas ce contexte.
import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { getPermissions } from '../common/auth/permissions.js';
import { getDb } from '../db/context.js';
import { roles, structures, tenants, users, userRoles } from '../db/schema.js';
import { HttpError } from '../http-errors.js';
import { structureInScope } from '../structures/service.js';

interface MeRow {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  level: string;
  status: string;
  mfaEnabled: boolean;
  structureId: string | null;
  structureName: string | null;
  structureType: string | null;
  tenantId: string | null;
  tenantName: string | null;
  tenantCode: string | null;
}

interface MenuEntry {
  module: string;
  label: string;
  route: string;
  group: string;
}

const MENU_DEFINITION: MenuEntry[] = [
  { module: 'tableau_de_bord', label: 'Tableau de bord', route: '/bo', group: 'Pilotage' },
  { module: 'parametrage', label: 'Agences', route: '/bo/agences', group: 'Configuration' },
  { module: 'parametrage', label: 'Paramètres', route: '/bo/parametrage', group: 'Configuration' },
  { module: 'parametrage', label: 'Portail', route: '/bo/portail', group: 'Configuration' },
  {
    module: 'utilisateurs',
    label: 'Utilisateurs',
    route: '/bo/utilisateurs',
    group: 'Équipe',
  },
  { module: 'roles', label: 'Rôles & permissions', route: '/bo/roles', group: 'Équipe' },
  { module: 'prospects', label: 'Prospects', route: '/bo/prospects', group: 'Clients' },
  { module: 'clients', label: 'Clients', route: '/bo/clients', group: 'Clients' },
  { module: 'demandes', label: 'Demandes de crédit', route: '/bo/demandes', group: 'Crédits' },
  { module: 'credits', label: 'Crédits', route: '/bo/credits', group: 'Crédits' },
  { module: 'remboursements', label: 'Remboursements', route: '/bo/remboursements', group: 'Crédits' },
  { module: 'groupes', label: 'Groupes solidaires', route: '/bo/groupes', group: 'Crédits' },
  { module: 'tontines', label: 'Tontines', route: '/bo/tontines', group: 'Épargne' },
  { module: 'epargne', label: 'Épargne', route: '/bo/epargne', group: 'Épargne' },
  { module: 'caisse', label: 'Caisse', route: '/bo/caisse', group: 'Caisse' },
  { module: 'recouvrement', label: 'Recouvrement', route: '/bo/recouvrement', group: 'Caisse' },
  { module: 'comptabilite', label: 'Comptabilité', route: '/bo/comptabilite', group: 'Finances' },
  { module: 'reporting', label: 'Reporting', route: '/bo/reporting', group: 'Finances' },
  { module: 'facturation', label: 'Facturation', route: '/bo/facturation', group: 'Finances' },
  {
    module: 'notifications',
    label: 'Notifications',
    route: '/bo/notifications',
    group: 'Suivi',
  },
];

@Controller('api/v1')
export class MeController {
  // Validation du périmètre de consultation (plan-structures-agences.md S1.2) :
  // la structure demandée doit appartenir au sous-arbre visible de l'utilisateur.
  // Le périmètre est porté par le client (en-tête X-Structure) à chaque requête,
  // jamais persisté côté serveur.
  @Post('me/scope')
  async scope(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const structureId = typeof body.structureId === 'string' ? body.structureId : '';
    if (!structureId) throw new HttpError('structureId est requis.', 400, 'bad_request');
    if (!(await structureInScope(structureId))) {
      throw new HttpError('Structure hors périmètre de consultation.', 403, 'forbidden');
    }
    return { structureId };
  }

  @Get('me')
  async me(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) {
      throw new AuthError('unauthorized', 'Jeton manquant.');
    }
    const db = getDb();

    // Profil : user + structure + tenant (requêtes scopées RLS).
    // Super admin plateforme (level 'plateforme', sans tenant) : invisible
    // pour la RLS → lecture via app_me_get (SECURITY DEFINER, 0018).
    const row: Record<string, unknown> | undefined =
      req.auth.lvl === 'plateforme'
        ? (
            await db.execute<Record<string, unknown>>(
              sql`SELECT id, email, phone, first_name AS "firstName", last_name AS "lastName",
                         level, status, mfa_enabled,
                         structure_id AS "structureId", structure_name AS "structureName",
                         structure_type AS "structureType", tenant_id AS "tenantId",
                         tenant_name AS "tenantName", tenant_code AS "tenantCode"
                  FROM app_me_get(${req.auth.sub}::uuid)`
            )
          ).rows[0]
        : (
            await db
              .select({
                id: users.id,
                email: users.email,
                phone: users.phone,
                firstName: users.firstName,
                lastName: users.lastName,
                level: users.level,
                status: users.status,
                mfaEnabled: users.mfaEnabled,
                structureId: users.structureId,
                structureName: structures.name,
                structureType: structures.type,
                tenantId: users.tenantId,
                tenantName: tenants.name,
                tenantCode: tenants.code,
              })
              .from(users)
              .leftJoin(structures, eq(structures.id, users.structureId))
              .leftJoin(tenants, eq(tenants.id, users.tenantId))
              .where(eq(users.id, req.auth.sub))
              .limit(1)
          )[0];

    if (!row) {
      throw new AuthError('unauthorized', 'Utilisateur introuvable.');
    }

    const map = (r: Record<string, unknown>): MeRow => ({
      id: String(r.id),
      email: r.email == null ? null : String(r.email),
      phone: r.phone == null ? null : String(r.phone),
      firstName: r.firstName == null ? null : String(r.firstName),
      lastName: r.lastName == null ? null : String(r.lastName),
      level: String(r.level),
      status: String(r.status),
      mfaEnabled: Boolean(r.mfaEnabled),
      structureId: r.structureId == null ? null : String(r.structureId),
      structureName: r.structureName == null ? null : String(r.structureName),
      structureType: r.structureType == null ? null : String(r.structureType),
      tenantId: r.tenantId == null ? null : String(r.tenantId),
      tenantName: r.tenantName == null ? null : String(r.tenantName),
      tenantCode: r.tenantCode == null ? null : String(r.tenantCode),
    });
    const userRow = map(row);

    // Permissions + menu dynamique (reflet serveur — actors.md §6.1).
    const permissions = await getPermissions(req.auth.sub);
    const can = (module: string, action = 'lire'): boolean =>
      permissions.some(p => p.module === module && p.action === action);
    const menu = MENU_DEFINITION.filter(e => can(e.module)).map(({ module, label, route, group }) => ({
      module,
      label,
      route,
      group,
    }));

    // Rôles custom de l'utilisateur (user_roles → roles).
    const userRolesRows = await db
      .select({ code: roles.code, name: roles.name })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(userRoles.userId, req.auth.sub));

    return {
      user: {
        id: userRow.id,
        email: userRow.email,
        phone: userRow.phone,
        firstName: userRow.firstName,
        lastName: userRow.lastName,
        level: userRow.level,
        status: userRow.status,
        mfaEnabled: userRow.mfaEnabled,
        roles: userRolesRows.map(r => ({ code: r.code, name: r.name })),
      },
      impersonatedBy: await impersonatorInfo(req.auth),
      structure: userRow.structureId
        ? {
            id: userRow.structureId,
            name: userRow.structureName,
            type: userRow.structureType,
          }
        : null,
      tenant: userRow.tenantId
        ? {
            id: userRow.tenantId,
            name: userRow.tenantName,
            code: userRow.tenantCode,
          }
        : null,
      permissions,
      menu,
    };
  }
}

/** Info de l'acteur réel d'une session d'impersonation (migration 0036), sinon
 *  null. L'acteur est un compte plateforme (system / super admin) ou un super
 *  admin opérateur — on le lit via app_me_get (SECURITY DEFINER, invisible au
 *  RLS courant puisque le contexte est celui de la cible). */
async function impersonatorInfo(auth: NonNullable<Request['auth']>): Promise<{
  id: string;
  email: string | null;
} | null> {
  if (!auth.imp) return null;
  const db = getDb();
  const rows = await db.execute<{ email: string | null }>(
    sql`SELECT email FROM app_me_get(${auth.imp}::uuid)`
  );
  return { id: auth.imp, email: rows.rows[0]?.email ?? null };
}
