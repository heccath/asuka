// Controller « moi » (SP21, ADR-006).
// HYBRIDE Drizzle/Prisma : Prisma pour le CRUD, Drizzle pour les SQL functions RLS.
import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { getPermissions } from '../common/auth/permissions.js';
import { getDb, getPrisma } from '../db/context.js';
import { HttpError } from '../http-errors.js';
import { structureInScope } from '../structures/service.js';

interface MeRow { id: string; email: string | null; phone: string | null; firstName: string | null; lastName: string | null; level: string; status: string; mfaEnabled: boolean; structureId: string | null; structureName: string | null; structureType: string | null; tenantId: string | null; tenantName: string | null; tenantCode: string | null; }
interface MenuEntry { module: string; label: string; route: string; group: string; }

const MENU_DEFINITION: MenuEntry[] = [
  { module: 'tableau_de_bord', label: 'Tableau de bord', route: '/bo', group: 'Pilotage' },
  { module: 'parametrage', label: 'Agences', route: '/bo/agences', group: 'Configuration' },
  { module: 'parametrage', label: 'Paramètres', route: '/bo/parametrage', group: 'Configuration' },
  { module: 'parametrage', label: 'Portail', route: '/bo/portail', group: 'Configuration' },
  { module: 'utilisateurs', label: 'Utilisateurs', route: '/bo/utilisateurs', group: 'Équipe' },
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
  { module: 'notifications', label: 'Notifications', route: '/bo/notifications', group: 'Suivi' },
];

@Controller('api/v1')
export class MeController {
  @Post('me/scope')
  async scope(@Req() req: Request, @Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const structureId = typeof body.structureId === 'string' ? body.structureId : '';
    if (!structureId) throw new HttpError('structureId est requis.', 400, 'bad_request');
    if (!(await structureInScope(structureId))) throw new HttpError('Structure hors périmètre.', 403, 'forbidden');
    return { structureId };
  }

  @Get('me')
  async me(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const db = getDb();
    const prisma = getPrisma();
    let userRow: MeRow;

    if (req.auth.lvl === 'plateforme') {
      const result = await db.execute<Record<string, unknown>>(sql`SELECT id, email, phone, first_name AS "firstName", last_name AS "lastName", level, status, mfa_enabled, structure_id AS "structureId", structure_name AS "structureName", structure_type AS "structureType", tenant_id AS "tenantId", tenant_name AS "tenantName", tenant_code AS "tenantCode" FROM app_me_get(${req.auth.sub}::uuid)`);
      const row = result.rows[0];
      if (!row) throw new AuthError('unauthorized', 'Utilisateur introuvable.');
      userRow = { id: String(row.id), email: row.email == null ? null : String(row.email), phone: row.phone == null ? null : String(row.phone), firstName: row.firstName == null ? null : String(row.firstName), lastName: row.lastName == null ? null : String(row.lastName), level: String(row.level), status: String(row.status), mfaEnabled: Boolean(row.mfaEnabled), structureId: row.structureId == null ? null : String(row.structureId), structureName: row.structureName == null ? null : String(row.structureName), structureType: row.structureType == null ? null : String(row.structureType), tenantId: row.tenantId == null ? null : String(row.tenantId), tenantName: row.tenantName == null ? null : String(row.tenantName), tenantCode: row.tenantCode == null ? null : String(row.tenantCode) };
    } else {
      const row = await prisma.user.findFirst({ where: { id: req.auth.sub }, select: { id: true, email: true, phone: true, firstName: true, lastName: true, level: true, status: true, mfaEnabled: true, structureId: true, structure: { select: { name: true, type: true } }, tenantId: true, tenant: { select: { name: true, code: true } } } });
      if (!row) throw new AuthError('unauthorized', 'Utilisateur introuvable.');
      userRow = { id: row.id, email: row.email, phone: row.phone, firstName: row.firstName, lastName: row.lastName, level: row.level, status: row.status, mfaEnabled: row.mfaEnabled, structureId: row.structureId, structureName: row.structure?.name ?? null, structureType: row.structure?.type ?? null, tenantId: row.tenantId, tenantName: row.tenant?.name ?? null, tenantCode: row.tenant?.code ?? null };
    }

    const permissions = await getPermissions(req.auth.sub);
    const can = (module: string, action = 'lire'): boolean => permissions.some(p => p.module === module && p.action === action);
    const menu = MENU_DEFINITION.filter(e => can(e.module)).map(({ module, label, route, group }) => ({ module, label, route, group }));
    const userRolesRows = await prisma.userRole.findMany({ where: { userId: req.auth.sub }, include: { role: { select: { code: true, name: true } } } });

    return {
      user: { id: userRow.id, email: userRow.email, phone: userRow.phone, firstName: userRow.firstName, lastName: userRow.lastName, level: userRow.level, status: userRow.status, mfaEnabled: userRow.mfaEnabled, roles: userRolesRows.map(r => ({ code: r.role.code, name: r.role.name })) },
      impersonatedBy: await impersonatorInfo(req.auth),
      structure: userRow.structureId ? { id: userRow.structureId, name: userRow.structureName, type: userRow.structureType } : null,
      tenant: userRow.tenantId ? { id: userRow.tenantId, name: userRow.tenantName, code: userRow.tenantCode } : null,
      permissions, menu,
    };
  }
}

async function impersonatorInfo(auth: NonNullable<Request['auth']>): Promise<{ id: string; email: string | null } | null> {
  if (!auth.imp) return null;
  const db = getDb();
  const rows = await db.execute<{ email: string | null }>(sql`SELECT email FROM app_me_get(${auth.imp}::uuid)`);
  return { id: auth.imp, email: rows.rows[0]?.email ?? null };
}
