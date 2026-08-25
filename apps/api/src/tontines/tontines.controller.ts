// Controller tontines (P2 — plan point-systeme-complet.md) : cycles d'épargne
// rotative — liste, création, cotisation et clôture de levée. Gates :
// tontines.lire / tontines.creer / tontines.executer.
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { auditWrite } from '../db/audit.js';
import { getPrisma, getTenantId } from '../db/context.js';
import { HttpError } from '../http-errors.js';

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'tontines', action);
  return req.auth.sub;
}

@Controller('api/v1/tontines')
export class TontinesController {
  // Cycles de l'opérateur (RLS tenant) + compteurs membres/sessions.
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const prisma = getPrisma();
    const tenantId = await getTenantId();
    const rows = await prisma.tontine.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
    });
    const result = [];
    for (const t of rows) {
      const [memberCount, sessionCount] = await Promise.all([
        prisma.tontineMember.count({ where: { tontineId: t.id } }),
        prisma.tontineSession.count({ where: { tontineId: t.id } }),
      ]);
      result.push({ ...t, members: memberCount, sessions: sessionCount });
    }
    return { tontines: result };
  }

  // Création d'un cycle (contribution > 0, cycle_length > 0).
  @Post()
  async create(@Req() req: Request, @Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
    await gate(req, 'creer');
    const prisma = getPrisma();
    const tenantId = await getTenantId();
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const contribution = Number(body.contribution);
    const cycleLength = Number(body.cycleLength) || 12;
    if (!name) throw new HttpError('name est requis.', 400, 'bad_request');
    if (!Number.isFinite(contribution) || contribution <= 0) {
      throw new HttpError('contribution doit être un montant positif.', 400, 'bad_request');
    }

    const created = await prisma.tontine.create({
      data: {
        tenantId,
        name,
        type: typeof body.type === 'string' ? body.type : 'rotative',
        periodicity: typeof body.periodicity === 'string' ? body.periodicity : 'mensuelle',
        contribution: String(contribution),
        cycleLength,
        management: typeof body.management === 'string' ? body.management : 'imf',
      },
      select: { id: true },
    });

    await auditWrite({
      action: 'tontines.created',
      entityType: 'tontines',
      entityId: created.id,
      after: { name, contribution, cycleLength },
    });

    return { tontine: { id: created.id, name, contribution, cycleLength } };
  }

  // Cotisation sur la session courante (rotative) — montant = contribution du
  // cycle, pénalité optionnelle.
  @Post(':id/contributions')
  async contribute(
    @Req() req: Request,
    @Param('id') tontineId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'executer');
    const prisma = getPrisma();
    const tontine = await prisma.tontine.findUnique({ where: { id: tontineId } });
    if (!tontine) throw new HttpError('Tontine introuvable.', 404, 'not_found');

    const memberId = typeof body.memberId === 'string' ? body.memberId : '';
    if (!memberId) throw new HttpError('memberId est requis.', 400, 'bad_request');

    // Session planifiée la plus récente.
    const session = await prisma.tontineSession.findFirst({
      where: { tontineId },
      orderBy: { sessionNo: 'desc' },
    });
    if (!session) throw new HttpError('Aucune session planifiée pour ce cycle.', 400, 'bad_request');

    const penalty = Number(body.penalty) || 0;
    const created = await prisma.tontineContribution.create({
      data: {
        sessionId: session.id,
        memberId,
        amount: String(Number(tontine.contribution) + penalty),
        penalty: String(penalty),
        status: 'payee',
      },
      select: { id: true },
    });

    await auditWrite({
      action: 'tontines.contribution',
      entityType: 'tontine_contributions',
      entityId: created.id,
      after: { memberId, amount: Number(tontine.contribution) + penalty },
    });

    return { contribution: { id: created.id, amount: Number(tontine.contribution) + penalty } };
  }

  // Clôture d'une levée : pot = contributions de la session, gagnant désigné
  // (rotative) — la session passe 'cloturee'.
  @Post(':id/sessions/:sessionNo/levy')
  async levy(
    @Req() req: Request,
    @Param('id') tontineId: string,
    @Param('sessionNo') sessionNo: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'executer');
    const prisma = getPrisma();
    const session = await prisma.tontineSession.findFirst({
      where: { tontineId, sessionNo: Number(sessionNo) },
    });
    if (!session) throw new HttpError('Session introuvable.', 404, 'not_found');

    const potAgg = await prisma.tontineContribution.aggregate({
      where: { sessionId: session.id },
      _sum: { amount: true },
    });

    const winnerId = typeof body.winnerId === 'string' ? body.winnerId : null;
    await prisma.tontineSession.update({
      where: { id: session.id },
      data: {
        status: 'cloturee',
        potAmount: String(potAgg._sum.amount ?? 0),
        winnerId: winnerId ?? undefined,
      },
    });

    await auditWrite({
      action: 'tontines.levy_closed',
      entityType: 'tontine_sessions',
      entityId: session.id,
      before: { status: session.status },
      after: { status: 'cloturee', pot: String(potAgg._sum.amount ?? 0), winnerId },
    });

    return { session: { id: session.id, status: 'cloturee', pot: String(potAgg._sum.amount ?? 0) } };
  }
}
