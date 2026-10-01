// Controller rôles & permissions (P4 — point-systeme-complet.md) : l'éditeur
// RBAC permet au DG et au super admin de créer des rôles et de modifier leurs
// permissions. Gates : roles.lire / roles.modifier.
import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import { createRole, listRoles, removeRole, renameRole, setPermissions } from './service.js';

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'roles', action);
  return req.auth.sub;
}

@Controller('api/v1/roles')
export class RolesController {
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { roles: await listRoles() };
  }

  @Post()
  async create(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'modifier');
    const code = typeof body.code === 'string' ? body.code : '';
    const name = typeof body.name === 'string' ? body.name : '';
    if (!code.trim() || !name.trim()) {
      throw new HttpError('code et name sont requis.', 400, 'bad_request');
    }
    return { role: await createRole({ code, name }) };
  }

  @Patch(':id')
  async rename(
    @Req() req: Request,
    @Param('id') roleId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'modifier');
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) throw new HttpError('name est requis.', 400, 'bad_request');
    await renameRole(roleId, name);
    return { role: { id: roleId, name } };
  }

  @Put(':id/permissions')
  async permissions(
    @Req() req: Request,
    @Param('id') roleId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'modifier');
    const permissions = Array.isArray(body.permissions)
      ? (body.permissions as { module: string; action: string }[])
      : [];
    if (permissions.some(p => !p.module || !p.action)) {
      throw new HttpError('permissions : [{ module, action }] requis.', 400, 'bad_request');
    }
    return { updated: await setPermissions(roleId, permissions) };
  }

  @Delete(':id')
  async remove(@Req() req: Request, @Param('id') roleId: string): Promise<Record<string, unknown>> {
    await gate(req, 'modifier');
    await removeRole(roleId);
    return { deleted: true };
  }
}
