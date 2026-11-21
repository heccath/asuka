// Controller Imports de migration initiale (SP21, ADR-006) — reproduit
// routes/imports.ts (SP17 — US-P-10, integrations.md §6).
// Gate : clients.creer (écriture), clients.lire (lecture).
import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import { getImportDetail, importClients, listImports, previewClientsImport } from './service.js';

@Controller('api/v1/imports')
export class ImportsController {
  // Import de clients (CSV) — clients.creer.
  @Post('clients')
  async importClientsHandler(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'creer');
    const filename = typeof body.filename === 'string' ? body.filename : 'import-clients.csv';
    const content = typeof body.content === 'string' ? body.content : '';
    const structureId = typeof body.structureId === 'string' ? body.structureId : undefined;
    if (!content.trim()) {
      throw new HttpError('content (CSV) est requis.', 400, 'bad_request');
    }
    if (!structureId) {
      throw new HttpError('structureId est requis.', 400, 'bad_request');
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(structureId)) {
      throw new HttpError('structureId doit être un UUID.', 400, 'bad_request');
    }
    const result = await importClients({ filename, content, structureId, actor: req.auth.sub });
    return { import: result };
  }

  // Aperçu / contrôle qualité sans écriture — clients.creer.
  @HttpCode(200)
  @Post('clients/preview')
  async preview(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'creer');
    const content = typeof body.content === 'string' ? body.content : '';
    if (!content.trim()) {
      throw new HttpError('content (CSV) est requis.', 400, 'bad_request');
    }
    return { preview: await previewClientsImport(content) };
  }

  // Historique des imports — clients.lire.
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'lire');
    return { imports: await listImports() };
  }

  // Détail + erreurs — clients.lire.
  @Get(':id')
  async detail(@Req() req: Request, @Param('id') importId: string): Promise<unknown> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'clients', 'lire');
    return getImportDetail(importId);
  }
}
