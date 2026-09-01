// Controller tontines (P2 — plan point-systeme-complet.md) : cycles d'épargne
// rotative — liste, création, cotisation et clôture de levée.
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { and, count, desc, eq, sum } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { auditWrite } from '../db/audit.js';
import { getDb, getTenantId } from '../db/context.js';
import { tontineContributions, tontineMembers, tontineSessions, tontines } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'tontines', action);
  return req.auth.sub;
}

@Controller('api/v1/tontines')
export class TontinesController {
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const db = getDb();
    const tenantId = await getTenantId();
    const rows = await db.select().from(tontines).where(eq(tontines.tenantId, tenantId));
    const result = [];
    for (const t of rows) {
      const mem = await db
        .select({ c: count() })
        .from(tontineMembers)
        .where(eq(tontineMembers.tontineId, t.id));
      const ses = await db
        .select({ c: count() })
        .from(tontineSessions)
        .where(eq(tontineSessions.tontineId, t.id));
      result.push({ ...t, members: mem[0]?.c ?? 0, sessions: ses[0]?.c ?? 0 });
    }
    return { tontines: result };
  }

  @Post()
  async create(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'creer');
    const db = getDb();
    const tenantId = await getTenantId();
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const contribution = Number(body.contribution);
    const cycleLength = Number(body.cycleLength) || 12;
    if (!name) throw new HttpError('name est requis.', 400, 'bad_request');
    if (!Number.isFinite(contribution) || contribution <= 0) {
      throw new HttpError('contribution doit être un montant positif.', 400, 'bad_request');
    }

    const created = await db
      .insert(tontines)
      .values({
        tenantId,
        name,
        type: typeof body.type === 'string' ? body.type : 'rotative',
        periodicity: typeof body.periodicity === 'string' ? body.periodicity : 'mensuelle',
        contribution: String(contribution),
        cycleLength,
        management: typeof body.management === 'string' ? body.management : 'imf',
      })
      .returning({ id: tontines.id });

    await auditWrite({
      action: 'tontines.created',
      entityType: 'tontines',
      entityId: created[0].id,
      after: { name, contribution, cycleLength },
    });
    return { tontine: { id: created[0].id, name, contribution, cycleLength } };
  }

  @Post(':id/contributions')
  async contribute(
    @Req() req: Request,
    @Param('id') tontineId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'executer');
    const db = getDb();
    const tontine = await db.select().from(tontines).where(eq(tontines.id, tontineId)).limit(1);
    if (!tontine[0]) throw new HttpError('Tontine introuvable.', 404, 'not_found');

    const memberId = typeof body.memberId === 'string' ? body.memberId : '';
    if (!memberId) throw new HttpError('memberId est requis.', 400, 'bad_request');

    const session = await db
      .select()
      .from(tontineSessions)
      .where(eq(tontineSessions.tontineId, tontineId))
      .orderBy(desc(tontineSessions.sessionNo))
      .limit(1);
    if (!session[0])
      throw new HttpError('Aucune session planifiée pour ce cycle.', 400, 'bad_request');

    const penalty = Number(body.penalty) || 0;
    const created = await db
      .insert(tontineContributions)
      .values({
        sessionId: session[0].id,
        memberId,
        amount: String(Number(tontine[0].contribution) + penalty),
        penalty: String(penalty),
        status: 'payee',
      })
      .returning({ id: tontineContributions.id });

    await auditWrite({
      action: 'tontines.contribution',
      entityType: 'tontine_contributions',
      entityId: created[0].id,
      after: { memberId, amount: Number(tontine[0].contribution) + penalty },
    });
    return {
      contribution: { id: created[0].id, amount: Number(tontine[0].contribution) + penalty },
    };
  }

  @Post(':id/sessions/:sessionNo/levy')
  async levy(
    @Req() req: Request,
    @Param('id') tontineId: string,
    @Param('sessionNo') sessionNo: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'executer');
    const db = getDb();
    const session = await db
      .select()
      .from(tontineSessions)
      .where(
        and(
          eq(tontineSessions.tontineId, tontineId),
          eq(tontineSessions.sessionNo, Number(sessionNo))
        )
      )
      .limit(1);
    if (!session[0]) throw new HttpError('Session introuvable.', 404, 'not_found');

    const potAgg = await db
      .select({ total: sum(tontineContributions.amount) })
      .from(tontineContributions)
      .where(eq(tontineContributions.sessionId, session[0].id));
    const winnerId = typeof body.winnerId === 'string' ? body.winnerId : null;

    await db
      .update(tontineSessions)
      .set({
        status: 'cloturee',
        potAmount: String(potAgg[0]?.total ?? 0),
        winnerId: winnerId ?? undefined,
      })
      .where(eq(tontineSessions.id, session[0].id));

    await auditWrite({
      action: 'tontines.levy_closed',
      entityType: 'tontine_sessions',
      entityId: session[0].id,
      before: { status: session[0].status },
      after: { status: 'cloturee', pot: String(potAgg[0]?.total ?? 0), winnerId },
    });
    return {
      session: { id: session[0].id, status: 'cloturee', pot: String(potAgg[0]?.total ?? 0) },
    };
  }
}
