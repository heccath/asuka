// Controller Notifications (SP21, ADR-006) — reproduit routes/notifications.ts
// (SP2-T4 — SC-BO-47 centre de notifications).
import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import type { Request, Response } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { getDb } from '../db/context.js';
import { notifications } from '../db/schema.js';

import { sendNotification } from './service.js';

function stringParam(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

@Controller('api/v1/notifications')
export class NotificationsController {
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const db = getDb();
    const rows = await db
      .select({
        id: notifications.id,
        recipientType: notifications.recipientType,
        context: notifications.context,
        status: notifications.status,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(eq(notifications.recipientId, req.auth.sub))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    return { notifications: rows };
  }

  // 400 « single-key » ({ error: '<message>' }) reproduit à l'identique (@Res).
  @Post('send')
  async send(
    @Req() req: Request,
    @Body()
    body: {
      templateCode?: unknown;
      recipientType?: unknown;
      recipientId?: unknown;
      contact?: unknown;
      context?: unknown;
      channel?: unknown;
    },
    @Res() res: Response
  ): Promise<void> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    // Gate : l'envoi exige notifications.envoyer (RBAC).
    await gatePermission(req.auth.sub, 'notifications', 'envoyer');
    if (!stringParam(body.recipientType) || !stringParam(body.recipientId)) {
      res.status(400).json({ error: 'recipientType et recipientId sont requis.' });
      return;
    }
    const result = await sendNotification({
      templateCode: stringParam(body.templateCode) ? body.templateCode : undefined,
      recipientType: body.recipientType,
      recipientId: body.recipientId,
      contact: stringParam(body.contact) ? body.contact : undefined,
      context:
        body.context && typeof body.context === 'object'
          ? (body.context as Record<string, unknown>)
          : {},
      channel:
        body.channel === 'sms' || body.channel === 'email' || body.channel === 'in_app'
          ? body.channel
          : undefined,
    });
    res.status(201).json(result);
  }

  // Vérifie l'isolation : la requête passe par le pool applicatif (asuka_app) —
  // le RLS s'applique (les notifications d'un autre tenant sont invisibles).
  @Get('_verify_scope')
  async verifyScope(@Req() req: Request): Promise<{ scope: string; visible: number }> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const db = getDb();
    const rows = await db.execute(sql`SELECT count(*)::int AS n FROM notifications`);
    return { scope: 'tenant', visible: Number(rows.rows[0]?.n ?? 0) };
  }
}
