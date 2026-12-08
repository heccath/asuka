// Controller Portail self-service (SP21, ADR-006) — reproduit routes/portal.ts
// (SP18 — US-P-12 → 14, 17, 18).
// Gates : branding/settings/flags → parametrage.configurer (lecture : lire) ;
// utilisateurs → utilisateurs.lire / utilisateurs.configurer.
import { Body, Controller, Get, Param, Patch, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import {
  createUser,
  decideUser,
  getPortal,
  listFeatureFlags,
  listPendingUsers,
  listTeam,
  listUsers,
  reassignTeam,
  setFeatureFlag,
  setUserManager,
  setUserRoles,
  setUserStructure,
  setUserStatus,
  updateBranding,
  updateUserProfile,
  updateSettings,
  type BrandingInput,
  type SettingsInput,
} from './service.js';

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

@Controller('api/v1/portal')
export class PortalController {
  // Vue opérateur (US-P-18) — tout utilisateur authentifié du tenant.
  @Get()
  async portal(@Req() req: Request): Promise<unknown> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    return getPortal();
  }

  // Branding (US-P-13) — parametrage.configurer.
  @Patch('branding')
  async branding(@Req() req: Request, @Body() body: Record<string, unknown>): Promise<unknown> {
    const sub = await gate(req, 'parametrage', 'configurer');
    const input: BrandingInput = {
      displayName: str(body.displayName),
      logoUrl: str(body.logoUrl),
      primaryColor: str(body.primaryColor),
      secondaryColor: str(body.secondaryColor),
    };
    return updateBranding(sub, input);
  }

  // Paramètres (US-P-14) — parametrage.configurer.
  @Patch('settings')
  async settings(@Req() req: Request, @Body() body: Record<string, unknown>): Promise<unknown> {
    const sub = await gate(req, 'parametrage', 'configurer');
    const input: SettingsInput = {
      currencies: Array.isArray(body.currencies) ? (body.currencies as string[]) : undefined,
      languages: Array.isArray(body.languages) ? (body.languages as string[]) : undefined,
      rules:
        typeof body.rules === 'object' && body.rules !== null
          ? (body.rules as Record<string, unknown>)
          : undefined,
    };
    return updateSettings(sub, input);
  }

  // Feature flags (US-P-17) — lecture : parametrage.lire.
  @Get('flags')
  async flags(@Req() req: Request): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'parametrage', 'lire');
    void sub;
    return { flags: await listFeatureFlags() };
  }

  // Activer/désactiver un flag — parametrage.configurer.
  @Put('flags/:key')
  async setFlag(
    @Req() req: Request,
    @Param('key') key: string,
    @Body() body: Record<string, unknown>
  ): Promise<unknown> {
    const sub = await gate(req, 'parametrage', 'configurer');
    if (typeof body.enabled !== 'boolean') {
      throw new HttpError('enabled (booléen) est requis.', 400, 'bad_request');
    }
    return setFeatureFlag(sub, key, body.enabled);
  }

  // Utilisateurs — liste (utilisateurs.lire).
  @Get('users')
  async users(@Req() req: Request): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'utilisateurs', 'lire');
    void sub;
    return { users: await listUsers() };
  }

  // File d'attente d'approbation (BUG-3-002) — comptes en_attente.
  @Get('users/pending')
  async pendingUsers(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'utilisateurs', 'approuver');
    return { users: await listPendingUsers() };
  }

  // Approbation d'un compte en attente (utilisateurs.approuver) — le décideur
  // doit être distinct du créateur (double validation, DG-06).
  @Post('users/:id/approve')
  async approveUserHandler(
    @Req() req: Request,
    @Param('id') userId: string
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'utilisateurs', 'approuver');
    return { user: await decideUser(sub, userId, 'actif') };
  }

  // Refus d'un compte en attente (utilisateurs.approuver) — motif obligatoire.
  @Post('users/:id/reject')
  async rejectUserHandler(
    @Req() req: Request,
    @Param('id') userId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'utilisateurs', 'approuver');
    const motif = str(body.motif);
    if (!motif) throw new HttpError('Motif obligatoire en cas de refus.', 400, 'bad_request');
    return { user: await decideUser(sub, userId, 'refusee', motif) };
  }

  // Création d'utilisateur (utilisateurs.configurer).
  @Post('users')
  async createUserHandler(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'utilisateurs', 'configurer');
    const phone = str(body.phone);
    const email = str(body.email);
    const firstName = str(body.firstName) ?? '';
    const lastName = str(body.lastName) ?? '';
    const password =
      typeof body.password === 'string' && body.password.length > 0 ? body.password : undefined;
    const structureId = str(body.structureId);
    const roleCodes = Array.isArray(body.roleCodes) ? (body.roleCodes as string[]) : [];
    if (!structureId) {
      throw new HttpError('structureId est requis.', 400, 'bad_request');
    }
    if (!phone && !email) {
      throw new HttpError('Téléphone ou email requis.', 400, 'bad_request');
    }
    if (!firstName.trim() || !lastName.trim()) {
      throw new HttpError('Prénom et nom sont requis.', 400, 'bad_request');
    }
    const user = await createUser(sub, {
      email,
      phone: phone ?? '',
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      password,
      structureId,
      roleCodes,
    });
    return { user };
  }

  // Désactivation / réactivation (utilisateurs.configurer).
  // NB : un compte `en_attente` est refusé par le service (409) — la décision
  // passe par approve/reject ci-dessus (double validation, BUG-3-002).
  @Patch('users/:id/status')
  async setUserStatusHandler(
    @Req() req: Request,
    @Param('id') userId: string,
    @Body() body: Record<string, unknown>
  ): Promise<unknown> {
    const sub = await gate(req, 'utilisateurs', 'configurer');
    const status = body.status;
    if (status !== 'actif' && status !== 'desactive') {
      throw new HttpError('status : actif | desactive.', 400, 'bad_request');
    }
    return setUserStatus(sub, userId, status);
  }

  // Mise à jour du profil (nom, prénoms, email, téléphone) — utilisateurs.configurer.
  @Patch('users/:id/profile')
  async updateUserProfileHandler(
    @Req() req: Request,
    @Param('id') userId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'utilisateurs', 'configurer');
    const user = await updateUserProfile(sub, userId, {
      firstName: str(body.firstName),
      lastName: str(body.lastName),
      email: str(body.email),
      phone: typeof body.phone === 'string' ? body.phone : undefined,
    });
    return { user };
  }

  // Changement d'agence ou de siège de rattachement (utilisateurs.configurer).
  @Patch('users/:id/structure')
  async setUserStructureHandler(
    @Req() req: Request,
    @Param('id') userId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'utilisateurs', 'configurer');
    const structureId = str(body.structureId);
    if (!structureId) throw new HttpError('structureId est requis.', 400, 'bad_request');
    await setUserStructure(sub, userId, structureId);
    return { changed: true };
  }

  // Changement de rôles (utilisateurs.configurer) — remplacement complet.
  @Patch('users/:id/roles')
  async setUserRolesHandler(
    @Req() req: Request,
    @Param('id') userId: string,
    @Body() body: Record<string, unknown>
  ): Promise<unknown> {
    const sub = await gate(req, 'utilisateurs', 'configurer');
    const roleCodes = Array.isArray(body.roleCodes)
      ? (body.roleCodes as unknown[]).filter((c): c is string => typeof c === 'string')
      : [];
    return setUserRoles(sub, userId, roleCodes);
  }

  // Sous-utilisateurs (fin-C1/C3, phase 4) — rattachement à un responsable
  // (utilisateurs.configurer, même gate que les autres écritures sur un
  // compte). managerId: null détache.
  @Patch('users/:id/manager')
  async setUserManagerHandler(
    @Req() req: Request,
    @Param('id') userId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'utilisateurs', 'configurer');
    const managerId = body.managerId === null ? null : str(body.managerId);
    if (managerId === undefined) {
      throw new HttpError('managerId est requis (ou null pour détacher).', 400, 'bad_request');
    }
    await setUserManager(sub, userId, managerId);
    return { changed: true };
  }

  // Équipe d'un responsable (fin-C3) — directs et indirects.
  @Get('users/:id/team')
  async teamHandler(
    @Req() req: Request,
    @Param('id') managerId: string
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'utilisateurs', 'lire');
    void sub;
    return { team: await listTeam(managerId) };
  }

  // Réaffectation en lot (fin-C3/C4) — change le responsable de plusieurs
  // comptes en une fois (ex. avant de désactiver un responsable sortant).
  @Post('users/reassign')
  async reassignHandler(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'utilisateurs', 'configurer');
    const userIds = Array.isArray(body.userIds)
      ? (body.userIds as unknown[]).filter((c): c is string => typeof c === 'string')
      : [];
    if (userIds.length === 0) throw new HttpError('userIds est requis.', 400, 'bad_request');
    const newManagerId = body.newManagerId === null ? null : str(body.newManagerId);
    if (newManagerId === undefined) {
      throw new HttpError('newManagerId est requis (ou null pour détacher).', 400, 'bad_request');
    }
    await reassignTeam(sub, userIds, newManagerId);
    return { reassigned: userIds.length };
  }
}

/** Gate : renvoie l'id de l'utilisateur si authentifié + permission, sinon erreur. */
async function gate(req: Request, module: string, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, module, action);
  return req.auth.sub;
}
