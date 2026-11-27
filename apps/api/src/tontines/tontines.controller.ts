// Controller tontines : routes HTTP minces, la logique est dans `service.ts`.
import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { parseCalendarRange } from '../common/date-range.js';

import * as svc from './service.js';

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'tontines', action);
  return req.auth.sub;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (v === undefined ? undefined : Number(v));

@Controller('api/v1/tontines')
export class TontinesController {
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { tontines: await svc.listTontines() };
  }

  // Calendrier des sessions de toutes les tontines — déclaré AVANT ':id' (sinon « calendar » serait pris pour un id).
  @Get('calendar')
  async calendar(
    @Req() req: Request,
    @Query('from') from?: string,
    @Query('to') to?: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const range = parseCalendarRange(from, to);
    return { range, sessions: await svc.listTontineCalendar(range) };
  }

  @Get(':id')
  async detail(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return svc.getTontineDetail(id);
  }

  @Post()
  async create(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'creer');
    return { tontine: await svc.createTontine(body) };
  }

  @Post(':id/members')
  async addMember(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'creer');
    return { member: await svc.addMember(id, str(body.clientId) ?? '', num(body.rotationOrder)) };
  }

  @Post(':id/sessions')
  async generateSessions(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'creer');
    return { ...(await svc.planSessions(id, body.startDate)) };
  }

  @Post(':id/contributions')
  async contribute(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = await gate(req, 'executer');
    const contribution = await svc.contribute({
      tontineId: id,
      memberId: str(body.memberId) ?? '',
      sessionNo: num(body.sessionNo),
      registerId: body.registerId,
      userId,
      penalty: num(body.penalty),
      otpCode: str(body.otpCode),
      counterpartUser: str(body.counterpartUser),
    });
    return { contribution };
  }

  @Post(':id/sessions/:sessionNo/defaults')
  async recordDefault(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('sessionNo') sessionNo: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = await gate(req, 'executer');
    const result = await svc.recordDefault({
      tontineId: id,
      sessionNo: Number(sessionNo),
      memberId: str(body.memberId) ?? '',
      reason: str(body.reason) ?? '',
      userId,
    });
    return { default: result };
  }

  @Post(':id/sessions/:sessionNo/levy')
  async levy(
    @Req() req: Request,
    @Param('id') id: string,
    @Param('sessionNo') sessionNo: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = await gate(req, 'executer');
    const r = await svc.levy({
      tontineId: id,
      sessionNo: Number(sessionNo),
      registerId: body.registerId,
      userId,
      winnerId: str(body.winnerId),
      note: str(body.note),
      otpCode: str(body.otpCode),
      counterpartUser: str(body.counterpartUser),
    });
    return { session: { id: r.id, status: r.status, pot: String(r.pot), winnerId: r.winnerId } };
  }

  @Post(':id/close')
  async close(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'executer');
    return { tontine: await svc.closeCycle(id) };
  }
}
