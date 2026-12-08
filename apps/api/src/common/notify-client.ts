// Notification d'un client selon SA préférence de canal (phase 7, critère de
// sortie « notifications SMS ou e-mail selon les préférences »). Avant cette
// phase, aucun événement crédit (décision, décaissement) ne notifiait le
// client, et aucune préférence n'existait nulle part — le canal était
// toujours imposé par l'appelant (voir decisions-phase7.md).
import { Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import { getDb } from '../db/context.js';
import { clients } from '../db/schema.js';
import { sendNotification } from '../notifications/service.js';

const logger = new Logger('NotifyClient');

/** Canaux à tenter pour chaque préférence enregistrée. */
function channelsFor(pref: string): ('sms' | 'email')[] {
  if (pref === 'email') return ['email'];
  if (pref === 'les_deux') return ['sms', 'email'];
  return ['sms'];
}

/**
 * Envoie `message` au client selon sa préférence (`clients.notification_channel`).
 * Silencieux (log, pas d'exception) si le contact du canal choisi est absent
 * — un événement métier (décision crédit, décaissement) ne doit jamais
 * échouer parce que la notification qui l'accompagne n'a pas pu partir.
 */
export async function notifyClient(
  clientId: string,
  message: string,
  subject?: string
): Promise<void> {
  const db = getDb();
  const rows = await db
    .select({
      phone: clients.phone,
      email: clients.email,
      notificationChannel: clients.notificationChannel,
    })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  const client = rows[0];
  if (!client) return;

  for (const channel of channelsFor(client.notificationChannel)) {
    const contact = channel === 'email' ? client.email : client.phone;
    if (!contact) {
      logger.warn(
        `Notification ${channel} non envoyée (client ${clientId} sans contact ${channel}).`
      );
      continue;
    }
    try {
      await sendNotification({
        recipientType: 'client',
        recipientId: clientId,
        contact,
        channel,
        context: { message, objet: subject },
      });
    } catch (err) {
      logger.warn(
        `Notification ${channel} échouée pour le client ${clientId} : ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
}
