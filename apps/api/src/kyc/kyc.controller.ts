// Controller KYC (SP21, ADR-006) — reproduit routes/kyc.ts (US-C-01 → 07)
// + listes prospects/clients du back-office (prospects.lire / clients.lire).
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import {
  addClientDocument,
  convertToClient,
  decideKyc,
  listClients,
  listProspects,
  registerProspect,
  updateClient,
  type KycDecision,
  type UpdateClientInput,
} from './service.js';

function stringParam(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function stringOptional(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Erreurs du service d'inscription → statuts HTTP propres (jamais 500). */
function mapRegisterError(err: unknown): Error {
  // Drizzle encapsule l'erreur PostgreSQL dans err.cause — remonter la chaîne
  // pour reconnaître une violation d'unicité (SQLSTATE 23505 ; libellés EN ou
  // FR selon la locale du serveur, sinon fuite du SQL brut).
  let cur = err as { cause?: unknown; message?: string; code?: string } | undefined;
  while (cur) {
    const msg = typeof cur.message === 'string' ? cur.message : '';
    const sqlState = typeof cur.code === 'string' ? cur.code : '';
    const uniqueViolation =
      sqlState === '23505' ||
      /duplicate key|valeur dupliqu|contrainte unique|unique constraint/i.test(msg);
    if (uniqueViolation) {
      return new HttpError('Téléphone déjà enregistré.', 409, 'conflict');
    }
    cur = cur.cause as typeof cur | undefined;
  }
  if (err instanceof Error) {
    if (err.message.includes('introuvable')) {
      return new HttpError(err.message, 404, 'not_found');
    }
    if (!/Failed query/i.test(err.message)) {
      // Ex. « Aucune agence disponible pour la zone indiquée. »
      return new HttpError(err.message, 422, 'unprocessable');
    }
  }
  // Erreur SQL non reconnue : relâchée telle quelle → filtre global
  // (log structuré complet côté terminal, 500 propre côté client).
  return err as Error;
}

@Controller('api/v1')
export class KycController {
  // File prospects du back-office — prospects.lire.
  @Get('prospects')
  async prospects(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'prospects', 'lire');
    return { prospects: await listProspects() };
  }

  // Liste clients validés — clients.lire.
  @Get('clients')
  async clients(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'lire');
    return { clients: await listClients() };
  }

  // Inscription en ligne — publique (US-C-01). Un téléphone déjà enregistré
  // renvoie 409 (contrainte UNIQUE(tenant_id, phone)).
  @Post('prospects')
  async register(@Req() req: Request, @Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!req.auth?.tid && !req.header('x-tenant-id')) {
      throw new HttpError('Contexte opérateur manquant (tenant).', 400, 'bad_request');
    }
    if (!stringParam(body.firstName) || !stringParam(body.lastName) || !stringParam(body.phone)) {
      throw new HttpError('firstName, lastName et phone sont requis.', 400, 'bad_request');
    }
    try {
      const result = await registerProspect({
        firstName: body.firstName,
        lastName: body.lastName,
        phone: body.phone,
        email: stringOptional(body.email),
        zone: stringOptional(body.zone),
        onboardingChannel: body.onboardingChannel === 'en_ligne' ? 'en_ligne' : undefined,
      });
      return { prospect: result };
    } catch (err) {
      throw mapRegisterError(err);
    }
  }

  // Ouverture de dossier au guichet / par un agent (US-C-04, canal
  // 'guichet' | 'agent') — clients.creer. Même socle que l'inscription en
  // ligne : le dossier naît prospect, KYC à valider.
  @Post('clients')
  async openDossier(@Req() req: Request, @Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'creer');
    if (!req.auth.tid) {
      throw new HttpError(
        'Création impossible depuis un compte plateforme — rattachée à aucun opérateur.',
        403,
        'forbidden'
      );
    }
    if (!stringParam(body.firstName) || !stringParam(body.lastName) || !stringParam(body.phone)) {
      throw new HttpError('firstName, lastName et phone sont requis.', 400, 'bad_request');
    }
    const channel = body.onboardingChannel === 'agent' ? 'agent' : 'guichet';
    try {
      const result = await registerProspect({
        firstName: body.firstName,
        lastName: body.lastName,
        phone: body.phone,
        email: stringOptional(body.email),
        zone: stringOptional(body.zone),
        structureId: stringOptional(body.structureId),
        onboardingChannel: channel,
      });
      return { client: result };
    } catch (err) {
      throw mapRegisterError(err);
    }
  }

  // Ajout d'une pièce d'identité (US-C-02) — clients.creer.
  @Post('clients/:id/docs')
  async addDocument(
    @Req() req: Request,
    @Param('id') clientId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'creer');
    if (!stringParam(body.storageRef) || !stringParam(body.documentType)) {
      throw new HttpError('documentType et storageRef sont requis.', 400, 'bad_request');
    }
    const result = await addClientDocument({
      clientId,
      documentType: body.documentType as never,
      storageRef: body.storageRef,
      ocrData:
        body.ocrData && typeof body.ocrData === 'object'
          ? (body.ocrData as Record<string, unknown>)
          : undefined,
      validUntil: stringOptional(body.validUntil),
    });
    return { document: result };
  }

  // Décision KYC de l'agent (US-C-05 → 07) — clients.approuver.
  @HttpCode(200)
  @Post('clients/:id/kyc')
  async decide(
    @Req() req: Request,
    @Param('id') clientId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'approuver');
    const decision = body.decision;
    if (decision !== 'valide' && decision !== 'pieces_demandees' && decision !== 'refuse') {
      throw new HttpError(
        'decision invalide (valide | pieces_demandees | refuse).',
        400,
        'bad_request'
      );
    }
    const result = await decideKyc({
      clientId,
      decision: decision as KycDecision,
      motif: stringOptional(body.motif),
    });
    return { client: result };
  }

  // Modification d'un dossier (identité, agence) — clients.modifier.
  @Patch('clients/:id')
  async updateClient(
    @Req() req: Request,
    @Param('id') clientId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'modifier');
    const input: Record<string, unknown> = {};
    for (const key of ['firstName', 'lastName', 'phone', 'email', 'structureId'] as const) {
      if (key in body) input[key] = body[key];
    }
    if (input.firstName !== undefined && !stringParam(input.firstName)) {
      throw new HttpError('firstName ne peut pas être vide.', 400, 'bad_request');
    }
    if (input.lastName !== undefined && !stringParam(input.lastName)) {
      throw new HttpError('lastName ne peut pas être vide.', 400, 'bad_request');
    }
    if (input.phone !== undefined && !stringParam(input.phone)) {
      throw new HttpError('phone ne peut pas être vide.', 400, 'bad_request');
    }
    try {
      const result = await updateClient(clientId, input as UpdateClientInput);
      return { client: result };
    } catch (err) {
      throw mapRegisterError(err);
    }
  }

  // Conversion prospect → client (US-C-08) — clients.modifier. Un client est
  // toujours un prospect qualifié converti (hors imports de migration).
  @HttpCode(200)
  @Post('clients/:id/convert')
  async convert(@Req() req: Request, @Param('id') clientId: string): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'modifier');
    try {
      const result = await convertToClient(clientId);
      return { client: result };
    } catch (err) {
      throw mapRegisterError(err);
    }
  }
}
