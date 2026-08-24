// Controller KYC (SP21, ADR-006) — reproduit routes/kyc.ts (US-C-01 → 07)
// + listes prospects/clients du back-office (prospects.lire / clients.lire).
import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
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
  type KycDecision,
} from './service.js';

function stringParam(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function stringOptional(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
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
  async register(@Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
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
      if (err instanceof Error && err.message.includes('duplicate')) {
        throw new HttpError('Téléphone déjà enregistré.', 409, 'conflict');
      }
      throw err;
    }
  }

  // Ouverture de dossier au guichet / par un agent (US-C-04, canal
  // 'guichet' | 'agent') — clients.creer. Même socle que l'inscription en
  // ligne : le dossier naît prospect, KYC à valider.
  @Post('clients')
  async openDossier(@Req() req: Request, @Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'creer');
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
      if (err instanceof Error && err.message.includes('duplicate')) {
        throw new HttpError('Téléphone déjà enregistré.', 409, 'conflict');
      }
      throw err;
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
      if (err instanceof Error) {
        throw new HttpError(err.message, 409, 'conflict');
      }
      throw err;
    }
  }
}
