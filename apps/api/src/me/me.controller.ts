// Controller « moi » (SP21, ADR-006) — reproduit routes/me.ts : profil de
// l'utilisateur connecté + permissions effectives + menu dynamique (actors.md
// §6.1 — le menu est un reflet SERVEUR des permissions).
import { Controller, Get, Req } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { getPermissions } from '../common/auth/permissions.js';
import { getDb } from '../db/context.js';
import { structures, tenants, users } from '../db/schema.js';

interface MenuEntry {
  module: string;
  label: string;
  route: string;
  group: string;
}

const MENU_DEFINITION: MenuEntry[] = [
  { module: 'tableau_de_bord', label: 'Tableau de bord', route: '/bo', group: 'Pilotage' },
  { module: 'prospects', label: 'Prospects', route: '/bo/prospects', group: 'Clients' },
  { module: 'clients', label: 'Clients', route: '/bo/clients', group: 'Clients' },
  { module: 'demandes', label: 'Demandes de crédit', route: '/bo/demandes', group: 'Crédits' },
  { module: 'credits', label: 'Crédits', route: '/bo/credits', group: 'Crédits' },
  { module: 'groupes', label: 'Groupes solidaires', route: '/bo/groupes', group: 'Crédits' },
  { module: 'tontines', label: 'Tontines', route: '/bo/tontines', group: 'Épargne' },
  { module: 'epargne', label: 'Épargne', route: '/bo/epargne', group: 'Épargne' },
  { module: 'caisse', label: 'Caisse', route: '/bo/caisse', group: 'Caisse' },
  { module: 'recouvrement', label: 'Recouvrement', route: '/bo/recouvrement', group: 'Caisse' },
  { module: 'comptabilite', label: 'Comptabilité', route: '/bo/comptabilite', group: 'Finances' },
  { module: 'reporting', label: 'Reporting', route: '/bo/reporting', group: 'Finances' },
  {
    module: 'notifications',
    label: 'Notifications',
    route: '/bo/notifications',
    group: 'Administration',
  },
  {
    module: 'utilisateurs',
    label: 'Utilisateurs',
    route: '/bo/utilisateurs',
    group: 'Administration',
  },
  { module: 'parametrage', label: 'Paramètres', route: '/bo/parametrage', group: 'Administration' },
];

@Controller('api/v1')
export class MeController {
  @Get('me')
  async me(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) {
      throw new AuthError('unauthorized', 'Jeton manquant.');
    }
    const db = getDb();

    // Profil : user + structure + tenant (requêtes scopées RLS).
    const [userRow] = await db
      .select({
        id: users.id,
        email: users.email,
        phone: users.phone,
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
      .limit(1);

    if (!userRow) {
      throw new AuthError('unauthorized', 'Utilisateur introuvable.');
    }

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

    return {
      user: {
        id: userRow.id,
        email: userRow.email,
        phone: userRow.phone,
        level: userRow.level,
        status: userRow.status,
        mfaEnabled: userRow.mfaEnabled,
      },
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
