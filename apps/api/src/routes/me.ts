// Route « moi » (SP2-T3) : profil de l'utilisateur connecté + permissions
// effectives + menu dynamique (actors.md §6.1 — le menu est un reflet SERVEUR
// des permissions, jamais construit côté client).
import { eq, sql } from 'drizzle-orm';
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import { getDb } from '../db/context.js';
import { structures, tenants, users } from '../db/schema.js';

export const meRouter = Router();

// Table de correspondance module → entrée de menu (libellé, route, groupe).
// Le menu est filtré par les permissions `lire` de l'utilisateur.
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

export interface PermissionRow {
  module: string;
  action: string;
}

/**
 * Permissions effectives de l'utilisateur (rôles directs + héritage —
 * app_user_permissions, migration 0007).
 */
export async function getPermissions(userId: string): Promise<PermissionRow[]> {
  const db = getDb();
  const rows = await db.execute<Record<string, unknown>>(
    sql`SELECT module, action FROM app_user_permissions(${userId}::uuid)`
  );
  return rows.rows.map(r => ({ module: String(r.module), action: String(r.action) }));
}

/** Vérifie une permission (module.action) pour l'utilisateur authentifié. */
export async function requirePermission(
  userId: string,
  module: string,
  action: string
): Promise<boolean> {
  const permissions = await getPermissions(userId);
  return permissions.some(p => p.module === module && p.action === action);
}

meRouter.get('/api/v1/me', async (req, res, next) => {
  try {
    if (!req.auth) {
      throw new AuthError('unauthorized', 'Jeton manquant.');
    }
    const db = getDb();

    // Profil : user + structure + tenant (requêtes scopées RLS — l'utilisateur
    // ne voit que ses propres lignes).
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

    // Permissions + menu dynamique (reflet serveur — actors.md §6.1)
    const permissions = await getPermissions(req.auth.sub);
    const can = (module: string, action = 'lire'): boolean =>
      permissions.some(p => p.module === module && p.action === action);
    const menu = MENU_DEFINITION.filter(e => can(e.module)).map(
      ({ module, label, route, group }) => ({
        module,
        label,
        route,
        group,
      })
    );

    res.json({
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
    });
  } catch (err) {
    next(err);
  }
});
