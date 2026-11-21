// Controller Campagnes de relance (plan de finalisation D10a).
// Gates : notifications.lire (lecture), notifications.creer (création,
// modification, planification, annulation, suppression), notifications.executer
// (exécution immédiate).
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import {
  CAMPAIGN_CHANNELS,
  cancelCampaign,
  createCampaign,
  deleteCampaign,
  getCampaign,
  listCampaigns,
  listTemplates,
  parseAudience,
  previewAudience,
  runCampaign,
  scheduleCampaign,
  updateCampaign,
  validateCampaignInput,
} from './service.js';

function authed(req: Request): string {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  return req.auth.sub;
}

@Controller('api/v1/campaigns')
export class CampaignsController {
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gatePermission(authed(req), 'notifications', 'lire');
    return { campaigns: await listCampaigns() };
  }

  // Modèles de notification disponibles pour une campagne.
  @Get('templates')
  async templates(@Req() req: Request): Promise<Record<string, unknown>> {
    await gatePermission(authed(req), 'notifications', 'lire');
    return { templates: await listTemplates() };
  }

  // Aperçu de la cible (taille, joignables, échantillon) sans rien envoyer.
  @HttpCode(200)
  @Post('preview')
  async preview(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gatePermission(authed(req), 'notifications', 'lire');
    if (!(CAMPAIGN_CHANNELS as readonly string[]).includes(body.channel as string)) {
      throw new HttpError(`channel invalide (${CAMPAIGN_CHANNELS.join('|')}).`, 400, 'bad_request');
    }
    const preview = await previewAudience(
      parseAudience(body.audience),
      body.channel as (typeof CAMPAIGN_CHANNELS)[number]
    );
    return { preview };
  }

  @Get(':id')
  async detail(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gatePermission(authed(req), 'notifications', 'lire');
    return { ...(await getCampaign(id)) };
  }

  @Post()
  async create(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const actor = authed(req);
    await gatePermission(actor, 'notifications', 'creer');
    return { campaign: await createCampaign(actor, validateCampaignInput(body)) };
  }

  @Patch(':id')
  async update(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gatePermission(authed(req), 'notifications', 'creer');
    return { campaign: await updateCampaign(id, validateCampaignInput(body)) };
  }

  @HttpCode(200)
  @Post(':id/schedule')
  async schedule(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gatePermission(authed(req), 'notifications', 'creer');
    return { campaign: await scheduleCampaign(id) };
  }

  @HttpCode(200)
  @Post(':id/cancel')
  async cancel(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gatePermission(authed(req), 'notifications', 'creer');
    return { campaign: await cancelCampaign(id) };
  }

  // Exécution immédiate — notifications.executer.
  @HttpCode(200)
  @Post(':id/run')
  async run(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gatePermission(authed(req), 'notifications', 'executer');
    return { run: await runCampaign(id) };
  }

  @Delete(':id')
  async remove(@Req() req: Request, @Param('id') id: string): Promise<unknown> {
    await gatePermission(authed(req), 'notifications', 'creer');
    return deleteCampaign(id);
  }
}
