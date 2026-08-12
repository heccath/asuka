// Routes notifications (SP2-T4 — SC-BO-47 centre de notifications) :
//  - GET  /api/v1/notifications : notifications de l'utilisateur courant
//    (in_app) — centre de notifications du back-office ;
//  - POST /api/v1/notifications/send : envoi unitaire (test / opérationnel)
//    via le moteur multi-canaux (notifications/service.ts).
import { desc, eq, sql } from 'drizzle-orm';
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import { getDb } from '../db/context.js';
import { notifications } from '../db/schema.js';
import { sendNotification } from '../notifications/service.js';

import { requirePermission } from './me.js';

export const notificationsRouter = Router();

function stringParam(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

notificationsRouter.get('/api/v1/notifications', async (req, res, next) => {
  try {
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
    res.json({ notifications: rows });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/api/v1/notifications/send', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    // Gate de permission : l'envoi exige notifications.envoyer (RBAC — un
    // utilisateur sans rôle ne peut pas déclencher des SMS/emails).
    const allowed = await requirePermission(req.auth.sub, 'notifications', 'envoyer');
    if (!allowed) {
      res
        .status(403)
        .json({ error: 'forbidden', message: 'Permission notifications.envoyer requise.' });
      return;
    }
    const body = (req.body ?? {}) as {
      templateCode?: unknown;
      recipientType?: unknown;
      recipientId?: unknown;
      contact?: unknown;
      context?: unknown;
      channel?: unknown;
    };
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
  } catch (err) {
    next(err);
  }
});

// Vérifie l'isolation : la requête de vérification passe par le pool applicatif
// (asuka_app) — le RLS s'applique (les notifications d'un autre tenant sont invisibles).
notificationsRouter.get('/api/v1/notifications/_verify_scope', async (_req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.execute(sql`SELECT count(*)::int AS n FROM notifications`);
    res.json({ scope: 'tenant', visible: rows.rows[0]?.n ?? 0 });
  } catch (err) {
    next(err);
  }
});
