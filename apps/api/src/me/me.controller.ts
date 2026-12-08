// Controller « moi » (SP21, ADR-006).
// HYBRIDE Drizzle/Prisma : Prisma pour le CRUD, Drizzle pour les SQL functions RLS.
import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { getPermissions } from '../common/auth/permissions.js';
import { getDb } from '../db/context.js';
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
  { module: 'clients', label: 'Imports', route: '/bo/imports', group: 'Clients' },
  {
    module: 'parametrage',
    label: 'Intégrations',
    route: '/bo/integrations',
    group: 'Configuration',
  },
  { module: 'parametrage', label: 'Sauvegardes', route: '/bo/sauvegardes', group: 'Configuration' },
  { module: 'utilisateurs', label: 'Utilisateurs', route: '/bo/utilisateurs', group: 'Équipe' },
  { module: 'roles', label: 'Rôles & permissions', route: '/bo/roles', group: 'Équipe' },
  { module: 'prospects', label: 'Prospects', route: '/bo/prospects', group: 'Clients' },
  { module: 'clients', label: 'Clients', route: '/bo/clients', group: 'Clients' },
  { module: 'demandes', label: 'Demandes de crédit', route: '/bo/demandes', group: 'Crédits' },
  { module: 'credits', label: 'Crédits', route: '/bo/credits', group: 'Crédits' },
  {
    module: 'remboursements',
    label: 'Remboursements',
    route: '/bo/remboursements',
    group: 'Crédits',
  },
  { module: 'groupes', label: 'Groupes solidaires', route: '/bo/groupes', group: 'Crédits' },
  { module: 'tontines', label: 'Tontines', route: '/bo/tontines', group: 'Épargne' },
  { module: 'epargne', label: 'Épargne', route: '/bo/epargne', group: 'Épargne' },
  { module: 'caisse', label: 'Caisse', route: '/bo/caisse', group: 'Caisse' },
  { module: 'recouvrement', label: 'Recouvrement', route: '/bo/recouvrement', group: 'Caisse' },
  { module: 'comptabilite', label: 'Comptabilité', route: '/bo/comptabilite', group: 'Finances' },
  { module: 'reporting', label: 'Reporting', route: '/bo/reporting', group: 'Finances' },
  { module: 'facturation', label: 'Facturation', route: '/bo/facturation', group: 'Finances' },
  { module: 'notifications', label: 'Notifications', route: '/bo/notifications', group: 'Suivi' },
  { module: 'notifications', label: 'Campagnes', route: '/bo/campagnes', group: 'Suivi' },
];

@Controller('api/v1')
export class MeController {
  @Post('me/scope')
  async scope(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const structureId = typeof body.structureId === 'string' ? body.structureId : '';
    if (!structureId) throw new HttpError('structureId est requis.', 400, 'bad_request');
    if (!(await structureInScope(structureId)))
      throw new HttpError('Structure hors périmètre.', 403, 'forbidden');
    return { structureId };
  }

  @Get('me')
  async me(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const db = getDb();

    // app_me_get est SECURITY DEFINER : contourne la RLS structure — nécessaire
    // car une requête exécutée hors transaction de requête (impersonation)
    // n'a pas de structure courante, et le profil doit rester lisible.
    // Depuis 0058, la fonction ne renvoie plus de colonnes tenant_* (ADR-007).
    const result = await db.execute<Record<string, unknown>>(
      sql`SELECT id, email, phone, first_name AS "firstName", last_name AS "lastName", level, status, mfa_enabled, structure_id AS "structureId", structure_name AS "structureName", structure_type AS "structureType" FROM app_me_get(${req.auth.sub}::uuid)`
    );
    const row = result.rows[0];
    if (!row) throw new AuthError('unauthorized', 'Utilisateur introuvable.');
    const userRow: MeRow = {
      id: String(row.id),
      email: row.email == null ? null : String(row.email),
      phone: row.phone == null ? null : String(row.phone),
      firstName: row.firstName == null ? null : String(row.firstName),
      lastName: row.lastName == null ? null : String(row.lastName),
      level: String(row.level),
      status: String(row.status),
      mfaEnabled: Boolean(row.mfaEnabled),
      structureId: row.structureId == null ? null : String(row.structureId),
      structureName: row.structureName == null ? null : String(row.structureName),
      structureType: row.structureType == null ? null : String(row.structureType),
    };

    const permissions = await getPermissions(req.auth.sub);
    const can = (module: string, action = 'lire'): boolean =>
      permissions.some(p => p.module === module && p.action === action);
    const menu = MENU_DEFINITION.filter(e => can(e.module)).map(
      ({ module, label, route, group }) => ({ module, label, route, group })
    );
    // Rôles via getDb() (RLS tenant) — prisma hors transaction ne voit pas le tenant (rôle vide sur impersonation).
    const rolesResult = await db.execute<{ code: string; name: string }>(
      sql`SELECT r.code, r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ${req.auth.sub}::uuid ORDER BY r.code`
    );
    const userRolesRows = rolesResult.rows;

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
        ? { id: userRow.structureId, name: userRow.structureName, type: userRow.structureType }
        : null,
      // Opérateur unique (ADR-007) : le singleton `operator`. Renvoyé pour
      // que le front affiche l'entité sans passer par `tenant`.
      operator: await operatorInfo(db),
      // `tenant` reste dans le contrat HTTP pour compatibilité : toujours
      // null depuis 0052. À retirer quand plus aucun client ne le lit.
      tenant: null,
      permissions,
      menu,
    };
  }
}

async function impersonatorInfo(
  auth: NonNullable<Request['auth']>
): Promise<{ id: string; email: string | null } | null> {
  if (!auth.imp) return null;
  const db = getDb();
  const rows = await db.execute<{ email: string | null }>(
    sql`SELECT email FROM app_me_get(${auth.imp}::uuid)`
  );
  return { id: auth.imp, email: rows.rows[0]?.email ?? null };
}

/** Singleton `operator` (ADR-007) — l'entité exploitée, plus le `tenant`. */
async function operatorInfo(db: ReturnType<typeof getDb>): Promise<{
  id: string;
  code: string;
  name: string;
  country: string;
  baseCurrency: string;
  logoUrl: string | null;
  primaryColor: string | null;
} | null> {
  // logo_url/primary_color (phase 10, D10e) : lus ici, pas derrière
  // `parametrage.lire` comme `/api/v1/tenant` — la marque opérateur doit
  // s'appliquer pour TOUS les rôles authentifiés, pas seulement les
  // porteurs de la permission de configuration (decisions-phase10.md).
  const rows = await db.execute<{
    id: string;
    code: string;
    name: string;
    country: string;
    baseCurrency: string;
    logoUrl: string | null;
    primaryColor: string | null;
  }>(
    sql`SELECT id, code, name, country, base_currency AS "baseCurrency",
               logo_url AS "logoUrl", primary_color AS "primaryColor"
          FROM operator LIMIT 1`
  );
  const row = rows.rows[0];
  if (!row) return null;
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    country: String(row.country),
    baseCurrency: String(row.baseCurrency),
    logoUrl: row.logoUrl == null ? null : String(row.logoUrl),
    primaryColor: row.primaryColor == null ? null : String(row.primaryColor),
  };
}
