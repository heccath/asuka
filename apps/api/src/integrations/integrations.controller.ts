// Controller Intégrations (SP21, ADR-006) — reproduit routes/integrations.ts
// (SP17 — US-P-08, integrations.md §7).
// Gate : parametrage.configurer (configurateur), lecture → parametrage.lire.
import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import {
  activateIntegration,
  configureIntegration,
  listIntegrations,
  listProviders,
  suspendIntegration,
  testSandboxIntegration,
} from './service.js';

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

@Controller('api/v1/integrations')
export class IntegrationsController {
  // Catalogue des fournisseurs — parametrage.lire.
  @Get('providers')
  async providers(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'parametrage', 'lire');
    return { providers: await listProviders() };
  }

  // Configs du tenant — parametrage.lire.
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'parametrage', 'lire');
    return { integrations: await listIntegrations() };
  }

  // Configurer une intégration (sandbox par défaut) — parametrage.configurer.
  @Post()
  async configure(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'parametrage', 'configurer');
    const providerCode = str(body.providerCode);
    if (!providerCode) {
      throw new HttpError('providerCode est requis.', 400, 'bad_request');
    }
    const integration = await configureIntegration(req.auth.sub, {
      providerCode,
      environment: body.environment === 'production' ? 'production' : 'sandbox',
      credentials:
        typeof body.credentials === 'object' && body.credentials !== null
          ? (body.credentials as Record<string, unknown>)
          : {},
      merchantCode: str(body.merchantCode),
      thresholds:
        typeof body.thresholds === 'object' && body.thresholds !== null
          ? (body.thresholds as Record<string, unknown>)
          : undefined,
      fees:
        typeof body.fees === 'object' && body.fees !== null
          ? (body.fees as Record<string, unknown>)
          : undefined,
    });
    return { integration };
  }

  // Test sandbox — parametrage.configurer.
  @HttpCode(200)
  @Post(':id/test')
  async test(
    @Req() req: Request,
    @Param('id') integrationId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'parametrage', 'configurer');
    return { integration: await testSandboxIntegration(req.auth.sub, integrationId) };
  }

  // Activation production (test sandbox requis) — parametrage.configurer.
  @HttpCode(200)
  @Post(':id/activate')
  async activate(
    @Req() req: Request,
    @Param('id') integrationId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'parametrage', 'configurer');
    return { integration: await activateIntegration(req.auth.sub, integrationId) };
  }

  // Suspension — parametrage.configurer.
  @HttpCode(200)
  @Post(':id/suspend')
  async suspend(
    @Req() req: Request,
    @Param('id') integrationId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'parametrage', 'configurer');
    return { integration: await suspendIntegration(req.auth.sub, integrationId) };
  }
}
