// Controller console plateforme (SP21, ADR-006) — reproduit routes/platform.ts
// (SP16 — US-P-01 → 06, SP20 — US-P-25/26).
// Gate : compte « plateforme » (claim lvl du jeton). Les fonctions SQL
// SECURITY DEFINER re-vérifient l'autorisation en profondeur.
import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { HttpError } from '../http-errors.js';

import { listPlatformAudit } from './audit.js';
import {
  createTenant,
  createTenantProduct,
  createTenantRole,
  createTenantStructure,
  createTenantUser,
  getTenant,
  listTenantProducts,
  listTenantRoles,
  listTenants,
  listTenantUsers,
  PlatformError,
  updateTenant,
  updateTenantStatus,
  wizardList,
  wizardUpsert,
  type CreateTenantProductInput,
  type WizardStepStatus,
} from './onboarding.js';
import {
  closeSupportSession,
  listPlatformInvoices,
  listSupportSessions,
  openSupportSession,
  supervision,
  tenantHealth,
  type PlatformBillingView,
} from './supervision.js';
import {
  createPlatformUser,
  disablePlatformUser,
  listPlatformUsers,
} from './users.js';

const STEP_KEYS = new Set([
  'identite_localisation',
  'devises_langues',
  'structure_organisationnelle',
  'profils_roles',
  'catalogue_produits',
  'parametres_financiers',
  'integrations',
  'branding',
  'utilisateurs_initiaux',
  'import_donnees',
]);

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

/** Gate : compte plateforme (les fonctions SQL re-vérifient en profondeur). */
function requirePlatform(req: Request): string {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  if (req.auth.lvl !== 'plateforme') {
    throw new PlatformError('Accès console plateforme requis.', 403, 'forbidden');
  }
  return req.auth.sub;
}

@Controller('api/v1/platform')
export class PlatformController {
  // Création d'un tenant (US-P-01) — super admin plateforme.
  @Post('tenants')
  async createTenantHandler(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const code = str(body.code);
    const name = str(body.name);
    const country = str(body.country);
    const currency = str(body.currency);
    const adminEmail = str(body.adminEmail);
    const adminPassword = str(body.adminPassword);
    const config =
      typeof body.config === 'object' && body.config !== null
        ? (body.config as Record<string, unknown>)
        : {};

    if (!code || !name || !country || !currency || !adminEmail || !adminPassword) {
      throw new HttpError(
        'code, name, country, currency, adminEmail et adminPassword sont requis.',
        400,
        'bad_request'
      );
    }
    if (!/^[A-Za-z0-9_-]{2,20}$/.test(code)) {
      throw new HttpError(
        'code : 2 à 20 caractères alphanumériques (tiret/souligné autorisés).',
        400,
        'bad_request'
      );
    }
    if (!/^[A-Za-z]{2}$/.test(country)) {
      throw new HttpError('country : ISO 3166 (2 lettres).', 400, 'bad_request');
    }
    if (!/^[A-Za-z]{3}$/.test(currency)) {
      throw new HttpError('currency : ISO 4217 (3 lettres).', 400, 'bad_request');
    }

    const adminFirstName = str(body.adminFirstName) ?? '';
    const adminLastName = str(body.adminLastName) ?? '';
    const tenant = await createTenant(userId, {
      code,
      name,
      country,
      currency,
      adminEmail,
      adminPassword,
      adminFirstName,
      adminLastName,
      config,
    });
    return { tenant };
  }

  // Liste des tenants (console plateforme).
  @Get('tenants')
  async tenants(@Req() req: Request): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    return { tenants: await listTenants(userId) };
  }

  // Détail d'un tenant (structures, wizard, produits).
  @Get('tenants/:id')
  async tenant(@Req() req: Request, @Param('id') tenantId: string): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    return { tenant: await getTenant(userId, tenantId) };
  }

  // Changement de statut (US-P-09 : activation, suspension, sortie).
  @Put('tenants/:id/status')
  async tenantStatus(
    @Req() req: Request,
    @Param('id') tenantId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const status = body.status;
    if (!['essai', 'actif', 'suspendu', 'sortie'].includes(status as string)) {
      throw new HttpError('status : essai | actif | suspendu | sortie.', 400, 'bad_request');
    }
    return {
      tenant: await updateTenantStatus(userId, tenantId, status as 'essai' | 'actif' | 'suspendu' | 'sortie'),
    };
  }

  // Configuration d'un opérateur (US-P-01 complément — identité, pays, devise).
  @Put('tenants/:id')
  async tenantConfig(
    @Req() req: Request,
    @Param('id') tenantId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const name = str(body.name);
    const country = str(body.country);
    const currency = str(body.currency);
    if (!name) throw new HttpError('name requis.', 400, 'bad_request');
    if (!/^[A-Za-z]{2}$/.test(country ?? '')) {
      throw new HttpError('country : ISO 3166 (2 lettres).', 400, 'bad_request');
    }
    if (!/^[A-Za-z]{3}$/.test(currency ?? '')) {
      throw new HttpError('currency : ISO 4217 (3 lettres).', 400, 'bad_request');
    }
    return {
      tenant: await updateTenant(userId, tenantId, {
        name,
        country: country!,
        currency: currency!,
        config:
          typeof body.config === 'object' && body.config !== null
            ? (body.config as Record<string, unknown>)
            : {},
      }),
    };
  }

  // Comptes de l'opérateur : liste + création (US-P-05 complément).
  @Get('tenants/:id/users')
  async tenantUsers(
    @Req() req: Request,
    @Param('id') tenantId: string
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    return { users: await listTenantUsers(userId, tenantId) };
  }

  @Post('tenants/:id/users')
  async tenantUsersCreate(
    @Req() req: Request,
    @Param('id') tenantId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const structureId = str(body.structureId);
    const email = str(body.email);
    const password = str(body.password);
    const roleCodes = Array.isArray(body.roleCodes)
      ? body.roleCodes.filter((r): r is string => typeof r === 'string')
      : [];
    if (!structureId || !email || !password || roleCodes.length === 0) {
      throw new HttpError(
        'structureId, email, password et roleCodes (≥ 1) sont requis.',
        400,
        'bad_request'
      );
    }
    const firstName = typeof body.firstName === 'string' ? body.firstName : '';
    const lastName = typeof body.lastName === 'string' ? body.lastName : '';
    if (!firstName.trim() || !lastName.trim()) {
      throw new HttpError('Prénom et nom sont requis.', 400, 'bad_request');
    }
    return {
      user: await createTenantUser(userId, tenantId, {
        structureId,
        email,
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        roleCodes,
      }),
    };
  }

  // Catalogue produits de l'opérateur : liste + création (US-P-06 complément).
  @Get('tenants/:id/products')
  async tenantProducts(
    @Req() req: Request,
    @Param('id') tenantId: string
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    return { products: await listTenantProducts(userId, tenantId) };
  }

  @Post('tenants/:id/products')
  async tenantProductsCreate(
    @Req() req: Request,
    @Param('id') tenantId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const code = str(body.code);
    const name = str(body.name);
    const type = str(body.type);
    const currency = str(body.currency);
    if (!code || !name || !type || !currency) {
      throw new HttpError('code, name, type et currency sont requis.', 400, 'bad_request');
    }
    return {
      product: await createTenantProduct(userId, tenantId, {
        code,
        name,
        type,
        currency,
        params:
          typeof body.params === 'object' && body.params !== null
            ? (body.params as Record<string, unknown>)
            : {},
        fees: Array.isArray(body.fees) ? (body.fees as CreateTenantProductInput['fees']) : [],
      }),
    };
  }

  // Structures de l'opérateur : création d'agences / points de service
  // (US-P-04 complément) — rattachement des utilisateurs (US-P-05).
  @Post('tenants/:id/structures')
  async tenantStructuresCreate(
    @Req() req: Request,
    @Param('id') tenantId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const name = str(body.name);
    const type = str(body.type);
    if (!name || !type) {
      throw new HttpError('name et type sont requis.', 400, 'bad_request');
    }
    return {
      structure: await createTenantStructure(userId, tenantId, {
        name,
        type: type as 'siege' | 'agence' | 'point_de_service',
        zone: typeof body.zone === 'string' ? body.zone : undefined,
        parentId: typeof body.parentId === 'string' ? body.parentId : null,
      }),
    };
  }

  // Rôles & profils de l'opérateur : liste + création de profils personnalisés
  // (US-P-05 complément) — RBAC.
  @Get('tenants/:id/roles')
  async tenantRoles(
    @Req() req: Request,
    @Param('id') tenantId: string
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    return { roles: await listTenantRoles(userId, tenantId) };
  }

  @Post('tenants/:id/roles')
  async tenantRolesCreate(
    @Req() req: Request,
    @Param('id') tenantId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const code = str(body.code);
    const name = str(body.name);
    if (!code || !name) {
      throw new HttpError('code et name sont requis.', 400, 'bad_request');
    }
    return {
      role: await createTenantRole(userId, tenantId, {
        code,
        name,
        permissions: Array.isArray(body.permissions)
          ? (body.permissions as Array<{ module: string; action: string }>)
          : [],
      }),
    };
  }

  // Étapes du wizard (US-P-02 — super admin plateforme ou opérateur self-service).
  @Get('tenants/:id/wizard')
  async wizard(@Req() req: Request, @Param('id') tenantId: string): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    return { steps: await wizardList(req.auth.sub, tenantId) };
  }

  // Progression d'une étape du wizard (upsert, reprenable).
  @Put('tenants/:id/wizard/:stepKey')
  async wizardStep(
    @Req() req: Request,
    @Param('id') tenantId: string,
    @Param('stepKey') stepKey: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!STEP_KEYS.has(stepKey)) {
      throw new HttpError(
        `stepKey inconnu : ${stepKey} (10 étapes, multi-tenant.md §3.2).`,
        400,
        'bad_request'
      );
    }
    const status = body.status;
    if (!['a_faire', 'en_cours', 'fait'].includes(status as string)) {
      throw new HttpError('status : a_faire | en_cours | fait.', 400, 'bad_request');
    }
    const data =
      typeof body.data === 'object' && body.data !== null
        ? (body.data as Record<string, unknown>)
        : {};
    const step = await wizardUpsert(req.auth.sub, tenantId, stepKey, status as WizardStepStatus, data);
    return { step };
  }

  // ---------------------------------------------------------------------------
  // Supervision & support (SP20 — US-P-25/26, SP20-T3)
  // ---------------------------------------------------------------------------

  // KPI par opérateur (compteurs — jamais les données métier des clients).
  @Get('supervision')
  async supervisionHandler(@Req() req: Request): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    return { tenants: await supervision(userId) };
  }

  // Facturation consolidée plateforme (US-P-19 → 21) — toutes les factures
  // des opérateurs + totaux (CA abonnements, impayés).
  @Get('billing/invoices')
  async billingInvoices(@Req() req: Request): Promise<PlatformBillingView> {
    const userId = requirePlatform(req);
    const period = typeof req.query.period === 'string' ? req.query.period : undefined;
    return await listPlatformInvoices(userId, period);
  }

  // Santé détaillée d'un tenant (monitoring SP20-T3).
  @Get('tenants/:id/health')
  async health(@Req() req: Request, @Param('id') tenantId: string): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    return { health: await tenantHealth(userId, tenantId) };
  }

  // Ouverture d'une session support (US-P-26) — limitée, temporaire, tracée.
  @Post('support-sessions')
  async openSupport(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const tenantId = typeof body.tenantId === 'string' ? body.tenantId : undefined;
    const reason = typeof body.reason === 'string' ? body.reason : undefined;
    const durationMinutes = typeof body.durationMinutes === 'number' ? body.durationMinutes : undefined;
    const session = await openSupportSession(userId, {
      tenantId: tenantId ?? '',
      reason: reason ?? '',
      durationMinutes,
    });
    return { session };
  }

  // Clôture d'une session support active.
  @Post('support-sessions/:id/close')
  async closeSupport(
    @Req() req: Request,
    @Param('id') sessionId: string
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    return { session: await closeSupportSession(userId, sessionId) };
  }

  // Liste des sessions support (optionnellement par tenant).
  @Get('support-sessions')
  async supportSessions(
    @Req() req: Request,
    @Query() query: Record<string, string | undefined>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const tenantId = typeof query.tenantId === 'string' ? query.tenantId : undefined;
    return { sessions: await listSupportSessions(userId, tenantId) };
  }

  // ---- Utilisateurs plateforme (Phase E3, migration 0019) ------------------

  // Tous les utilisateurs de la plateforme (tous tenants + comptes plateforme).
  @Get('users')
  async users(@Req() req: Request): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    return { users: await listPlatformUsers(userId) };
  }

  // Création d'un compte plateforme (super_admin | support).
  @Post('users')
  async createUser(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const email = typeof body.email === 'string' ? body.email : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const roleCode = typeof body.roleCode === 'string' ? body.roleCode : '';
    const firstName = typeof body.firstName === 'string' ? body.firstName : '';
    const lastName = typeof body.lastName === 'string' ? body.lastName : '';
    if (!email || !password || !roleCode) {
      throw new HttpError('email, password et roleCode sont requis.', 400, 'bad_request');
    }
    if (!firstName.trim() || !lastName.trim()) {
      throw new HttpError('Prénom et nom sont requis.', 400, 'bad_request');
    }
    const id = await createPlatformUser(userId, { email, password, roleCode, firstName, lastName });
    return { user: { id } };
  }

  // Désactivation définitive d'un utilisateur (motif obligatoire, RG-2/RG-3).
  @Delete('users/:id')
  async deleteUser(
    @Req() req: Request,
    @Param('id') userId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const operatorId = requirePlatform(req);
    const motif = typeof body.motif === 'string' ? body.motif : '';
    if (!motif) {
      throw new HttpError('motif est requis (désactivation tracée).', 400, 'bad_request');
    }
    await disablePlatformUser(operatorId, userId, motif);
    return { user: { id: userId, status: 'desactive' } };
  }

  // Journal d'audit plateforme (migration 0020) — trans-tenant, super admin.
  @Get('audit')
  async audit(
    @Req() req: Request,
    @Query() query: Record<string, string | undefined>
  ): Promise<Record<string, unknown>> {
    const userId = requirePlatform(req);
    const tenantCode = typeof query.tenantCode === 'string' ? query.tenantCode : undefined;
    const limit = typeof query.limit === 'string' ? Number(query.limit) || 100 : 100;
    return { entries: await listPlatformAudit(userId, tenantCode, Math.min(limit, 500)) };
  }
}
