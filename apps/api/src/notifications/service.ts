// Moteur de notifications (SP2-T4 — notifications.md §3-4) :
//  - templates par opérateur (notification_templates) avec variables {nom}… ;
//  - canaux : sms / email / in_app / whatsapp (le socle log en console — les
//    fournisseurs réels s'injectent, voir integrations.md §7, même pattern
//    que l'OTP sender) ;
//  - traçabilité : notifications + notification_deliveries (status, coût,
//    provider_ref) — requête par le recouvrement Phase 1 (US-C-37, SMS à J+1).
//
// La requête passe par getDb() → transaction + RLS tenant de la requête
// courante (aucun filtre manuel).
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';

export type NotificationChannel = 'sms' | 'email' | 'in_app' | 'whatsapp';

export interface NotificationMessage {
  channel: NotificationChannel;
  recipient: string; // téléphone, email ou user_id (in_app)
  body: string;
  subject?: string; // email
  cost?: number; // coût du canal (suivi par agence — US-P-20)
}

/** Canal de livraison. Le socle log en console — injecter un vrai fournisseur
 *  (SMS, email, push) sans toucher au moteur (integrations.md §7). */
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

/** Injection du canal (tests). */
export function setNotificationSender(s: NotificationSender): void {
  sender = s;
}

export function getNotificationSender(): NotificationSender {
  return sender;
}

export interface SendNotificationInput {
  /** Code du template (ex. 'relance_echeance') — NULL pour un message libre. */
  templateCode?: string;
  /** Destinataire : 'client' / 'agent' / 'caissier'… (recipient_type). */
  recipientType: string;
  /** Identifiant du destinataire (client_id, user_id…). */
  recipientId: string;
  /** Contact cible : téléphone (sms) ou email. */
  contact?: string;
  /** Variables du template : {nom}, {montant}, {date}… */
  context?: Record<string, unknown>;
  /** Canal forcé (sinon : celui du template, ou sms par défaut). */
  channel?: NotificationChannel;
}

export interface RenderedNotification {
  templateId: string | null;
  channel: NotificationChannel;
  body: string;
  subject?: string;
}

/** Rend un template : remplace {variable} par les valeurs du contexte. */
export function renderTemplate(
  body: string,
  variables: string[],
  context: Record<string, unknown> = {}
): string {
  return body.replace(/\{(\w+)\}/g, (_match, key: string) => {
    if (key === 'nom' || key === 'prenom' || key === 'montant' || key === 'date') {
      return String(context[key] ?? `{${key}}`);
    }
    return variables.includes(key) ? String(context[key] ?? `{${key}}`) : `{${key}}`;
  });
}

/**
 * Envoie une notification : template → rendu → canal → traçabilité.
 * Écrit notifications + notification_deliveries + audit (notifications.send)
 * dans la transaction de la requête courante.
 */
export async function sendNotification(
  input: SendNotificationInput
): Promise<{ notificationId: string; channel: NotificationChannel }> {
  const db = getDb();

  let templateId: string | null = null;
  let body = '';
  let channel: NotificationChannel = input.channel ?? 'sms';
  let subject: string | undefined;

  if (input.templateCode) {
    // Template de l'opérateur courant (scopé RLS tenant) — le plus récent.
    const rows = await db.execute<Record<string, unknown>>(
      sql`
        SELECT id, channel, body, variables
        FROM notification_templates
        WHERE code = ${input.templateCode}
        LIMIT 1
      `
    );
    const tpl = rows.rows[0];
    if (tpl) {
      templateId = String(tpl.id);
      channel = (input.channel ?? String(tpl.channel)) as NotificationChannel;
      const variables = Array.isArray(tpl.variables)
        ? (tpl.variables as unknown[]).map(v => String(v))
        : [];
      body = renderTemplate(String(tpl.body), variables, input.context ?? {});
      if (channel === 'email') subject = String(input.context?.objet ?? 'Notification Asuka');
    } else {
      throw new Error(
        `notification_templates : template '${input.templateCode}' introuvable pour ce tenant`
      );
    }
  } else {
    // Message libre : le corps est le message lui-même.
    body = String(input.context?.message ?? '');
    if (!body) throw new Error('Message vide : fournir templateCode ou context.message');
  }

  // Envoi via le canal injecté (console en socle, fournisseur réel plus tard).
  const { providerRef } = await sender.send({
    channel,
    recipient: input.contact ?? input.recipientId,
    body,
    subject,
  });

  // Traçabilité : notification + livraison (atomique à l'envoi).
  const inserted = await db.execute<{ id: string }>(sql`
    INSERT INTO notifications (tenant_id, template_id, recipient_type, recipient_id, context, status)
    VALUES (app_current_tenant(), ${templateId}::uuid, ${input.recipientType}, ${input.recipientId}::uuid, ${JSON.stringify(input.context ?? {})}::jsonb, 'envoyee')
    RETURNING id
  `);
  const notificationId = inserted.rows[0].id;

  await db.execute(sql`
    INSERT INTO notification_deliveries (notification_id, channel, provider_ref, delivered_at, cost)
    VALUES (${notificationId}::uuid, ${channel}, ${providerRef}, now(), 0)
  `);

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
