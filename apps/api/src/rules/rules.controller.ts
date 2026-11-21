// Contrôleur des règles métier (D7). Lecture : parametrage.lire ; écriture :
// parametrage.configurer (+ audit dans le service).
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import { requireRuleDefinition } from './catalog.js';
import {
  createRule,
  deleteRule,
  getRule,
  getRuleCatalog,
  getRuleHistory,
  listRules,
  resolveRule,
  setRuleStatus,
  updateRule,
  type RuleScopeType,
  type RuleStatus,
} from './rules.service.js';

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'parametrage', action);
  return req.auth.sub;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function nullableStr(v: unknown): string | null | undefined {
  if (v === null) return null;
  return typeof v === 'string' ? v : undefined;
}

@Controller('api/v1/rules')
export class RulesController {
  @Get('catalog')
  async catalog(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { catalog: getRuleCatalog() };
  }

  @Get()
  async list(
    @Req() req: Request,
    @Query('key') key?: string,
    @Query('status') status?: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { rules: await listRules({ key, status }) };
  }

  /** Valeur effective d'une clé pour une portée (règle active la plus spécifique, sinon défaut). */
  @Get('resolve')
  async resolve(
    @Req() req: Request,
    @Query('key') key?: string,
    @Query('productId') productId?: string,
    @Query('structureId') structureId?: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const def = requireRuleDefinition(key ?? '');
    return { resolved: await resolveRule(def.key, { productId, structureId }) };
  }

  @Get(':id')
  async get(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { rule: await getRule(id) };
  }

  @Get(':id/history')
  async history(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { history: await getRuleHistory(id) };
  }

  @Post()
  async create(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'configurer');
    const rule = await createRule(sub, {
      key: str(body.key) ?? '',
      scopeType: str(body.scopeType) as RuleScopeType | undefined,
      scopeId: nullableStr(body.scopeId),
      value: body.value,
      validFrom: nullableStr(body.validFrom),
      validTo: nullableStr(body.validTo),
      status: str(body.status) as RuleStatus | undefined,
      reason: str(body.reason),
    });
    return { rule };
  }

  @Patch(':id')
  async update(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'configurer');
    return {
      rule: await updateRule(sub, id, {
        value: body.value,
        validFrom: nullableStr(body.validFrom),
        validTo: nullableStr(body.validTo),
        reason: str(body.reason),
      }),
    };
  }

  @Post(':id/activate')
  async activate(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'configurer');
    return { rule: await setRuleStatus(sub, id, 'actif', str(body?.reason)) };
  }

  @Post(':id/deactivate')
  async deactivate(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'configurer');
    return { rule: await setRuleStatus(sub, id, 'inactif', str(body?.reason)) };
  }

  @Delete(':id')
  async remove(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('reason') reason?: string
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'configurer');
    if (reason !== undefined && typeof reason !== 'string') {
      throw new HttpError('reason invalide.', 400, 'bad_request');
    }
    await deleteRule(sub, id, reason);
    return { ok: true };
  }
}
