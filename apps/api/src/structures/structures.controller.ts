// Controller structures (Phase S1/S2 — plan-structures-agences.md) : liste des
// structures visibles, CRUD, fermeture et rattachement de membres. Gates :
// parametrage.lire (lecture) / parametrage.configurer (mutations).
import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import {
  attachMember,
  createStructure,
  listStructures,
  setStructureStatus,
  updateStructure,
} from './service.js';

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'parametrage', action);
  return req.auth.sub;
}

@Controller('api/v1/structures')
export class StructuresController {
  // Structures visibles par l'utilisateur (périmètre RLS tenant).
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { structures: await listStructures() };
  }

  // Création d'une agence / point de service.
  @Post()
  async create(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'configurer');
    const name = str(body.name);
    const type = str(body.type);
    if (!name || !type) {
      throw new HttpError('name et type sont requis.', 400, 'bad_request');
    }
    const structure = await createStructure({
      name,
      type,
      zone: str(body.zone),
      parentId: typeof body.parentId === 'string' ? body.parentId : null,
    });
    return { structure };
  }

  // Modification (nom, zone, parent).
  @Patch(':id')
  async update(
    @Req() req: Request,
    @Param('id') structureId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'configurer');
    const structure = await updateStructure(structureId, {
      name: str(body.name),
      type: str(body.type),
      zone: typeof body.zone === 'string' ? body.zone : undefined,
      parentId: typeof body.parentId === 'string' ? body.parentId : undefined,
    });
    return { structure };
  }

  // Fermeture / réouverture d'une agence (motif obligatoire pour fermer).
  @Post(':id/status')
  async status(
    @Req() req: Request,
    @Param('id') structureId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'configurer');
    const status = body.status;
    if (status !== 'actif' && status !== 'fermee') {
      throw new HttpError('status : actif | fermee.', 400, 'bad_request');
    }
    const structure = await setStructureStatus(structureId, status, str(body.motif));
    return { structure };
  }

  // Rattachement d'un utilisateur à l'agence (RG-S5).
  @Post(':id/members')
  async attach(
    @Req() req: Request,
    @Param('id') structureId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'configurer');
    const userId = str(body.userId);
    if (!userId) throw new HttpError('userId est requis.', 400, 'bad_request');
    await attachMember(structureId, userId);
    return { attached: true };
  }
}
