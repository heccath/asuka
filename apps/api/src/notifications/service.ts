// Moteur de notifications (SP2-T4 — notifications.md §3-4).
// HYBRIDE Drizzle/Prisma : Prisma pour le CRUD, Drizzle pour les SQL functions RLS.
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';

import { EmailSender, isEmailConfigured, readEmailConfig } from './email-sender.js';

export type NotificationChannel = 'sms' | 'email' | 'in_app' | 'whatsapp';
export interface NotificationMessage {
  channel: NotificationChannel;
  recipient: string;
  body: string;
  subject?: string;
  cost?: number;
}

export interface NotificationSender {
  send(message: NotificationMessage): Promise<{ providerRef: string | null }>;
}
export class ConsoleNotificationSender implements NotificationSender {
  send(message: NotificationMessage): Promise<{ providerRef: string | null }> {
    console.log(
      `[notif dev] ${message.channel} → ${message.recipient}${message.subject ? ` « ${message.subject} »` : ''} : ${message.body}`
    );
    return Promise.resolve({ providerRef: null });
  }
}

let sender: NotificationSender = new ConsoleNotificationSender();
export function setNotificationSender(s: NotificationSender): void {
  sender = s;
}
export function getNotificationSender(): NotificationSender {
  return sender;
}

/**
 * Choisit le transport au démarrage : SMTP si les variables `SMTP_*` /
 * `MAIL_FROM` sont présentes, console sinon.
 *
 * L'application démarre donc dans les deux cas — en développement sans
 * identifiants, on veut voir le message dans la console plutôt que voir
 * l'envoi échouer. `console.warn` le signale pour que le silence ne passe
 * pas pour un envoi effectif.
 */
export function buildNotificationSender(): NotificationSender {
  if (isEmailConfigured()) {
    return new EmailSender(readEmailConfig());
  }
  console.warn(
    '[notif] SMTP non configuré (SMTP_HOST / SMTP_USER / SMTP_PASSWORD / MAIL_FROM) — les emails ne sont PAS envoyés, seulement journalisés.'
  );
  return new ConsoleNotificationSender();
}

export interface SendNotificationInput {
  templateCode?: string;
  recipientType: string;
  recipientId: string;
  contact?: string;
  context?: Record<string, unknown>;
  channel?: NotificationChannel;
}
export interface RenderedNotification {
  templateId: string | null;
  channel: NotificationChannel;
  body: string;
  subject?: string;
}

export function renderTemplate(
  body: string,
  variables: string[],
  context: Record<string, unknown> = {}
): string {
  return body.replace(/\{(\w+)\}/g, (_match, key: string) => {
    if (key === 'nom' || key === 'prenom' || key === 'montant' || key === 'date')
      return String(context[key] ?? `{${key}}`);
    return variables.includes(key) ? String(context[key] ?? `{${key}}`) : `{${key}}`;
  });
}

export async function sendNotification(
  input: SendNotificationInput
): Promise<{ notificationId: string; channel: NotificationChannel }> {
  const prisma = getPrisma();
  const db = getDb();

  let templateId: string | null = null;
  let body = '';
  let channel: NotificationChannel = input.channel ?? 'sms';
  let subject: string | undefined;

  if (input.templateCode) {
    const tpl = await prisma.notificationTemplate.findFirst({
      where: { code: input.templateCode },
    });
    if (tpl) {
      templateId = tpl.id;
      channel = (input.channel ?? tpl.channel) as NotificationChannel;
      const variables = Array.isArray(tpl.variables)
        ? (tpl.variables as unknown[]).map(v => String(v))
        : [];
      body = renderTemplate(tpl.body, variables, input.context ?? {});
      if (channel === 'email') {
        // Migration 0063 : l'objet vient du template. Avant, il était
        // surchargé par `context.objet` — un email sans objet finit en spam.
        subject = tpl.subject
          ? renderTemplate(tpl.subject, variables, input.context ?? {})
          : input.context?.objet
            ? String(input.context.objet)
            : 'Notification Asuka';
      }
    } else {
      throw new Error(`template '${input.templateCode}' introuvable pour ce tenant`);
    }
  } else {
    body = String(input.context?.message ?? '');
    if (!body) throw new Error('Message vide : fournir templateCode ou context.message');
  }

  const { providerRef } = await sender.send({
    channel,
    recipient: input.contact ?? input.recipientId,
    body,
    subject,
  });

  // Plus de `tenant_id` (ADR-007) : le scopage vient de la RLS structure.
  const inserted = await db.execute<{ id: string }>(sql`
    INSERT INTO notifications (template_id, recipient_type, recipient_id, context, status)
    VALUES (${templateId}::uuid, ${input.recipientType}, ${input.recipientId}::uuid, ${JSON.stringify(input.context ?? {})}::jsonb, 'envoyee')
    RETURNING id`);
  const notificationId = inserted.rows[0].id;

  await db.execute(
    sql`INSERT INTO notification_deliveries (notification_id, channel, provider_ref, delivered_at, cost) VALUES (${notificationId}::uuid, ${channel}, ${providerRef}, now(), 0)`
  );

  await auditWrite({
    action: 'notifications.send',
    entityType: 'notifications',
    entityId: notificationId,
    after: {
      channel,
      recipientType: input.recipientType,
      templateCode: input.templateCode ?? null,
    },
  });
  return { notificationId, channel };
}
