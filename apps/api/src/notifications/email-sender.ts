// Transport email (SMTP) — nodemailer.
//
// L'architecture de notification prévoit déjà une interface `NotificationSender` ;
// seule l'implémentation email manquait (le défaut ne faisait qu'un console.log).
// Ce fichier l'implémente, branchée sur Gmail via `SMTP_*` / `MAIL_FROM`.
//
// ⚠️ SÉCURITÉ
//   - Le mot de passe d'application n'est JAMAIS versionné : il se lit dans
//     l'environnement (`apps/api/.env`, gitignoré, ou le gestionnaire de
//     secrets en production).
//   - En son absence, `EmailSender` se déclare « non configuré » et
//     `buildNotificationSender()` retourne le sender console : l'application
//     démarre et fonctionne, sans envoi réel, et un avertissement le signale.
//
// Gmail impose une « App Password » (mot de passe d'application) et le
// MFA activé sur le compte : les identifiants Google ne fonctionnent pas.
import nodemailer, { type Transporter } from 'nodemailer';

import type { NotificationMessage, NotificationSender } from './service.js';

export interface EmailConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
}

/** `true` si les variables SMTP nécessaires sont présentes dans l'environnement. */
export function isEmailConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASSWORD &&
    process.env.MAIL_FROM
  );
}

export function readEmailConfig(): EmailConfig {
  return {
    host: process.env.SMTP_HOST ?? 'smtp.gmail.com',
    // 465 = SSL/TLS direct, 587 = STARTTLS. Gmail accepte les deux.
    port: Number(process.env.SMTP_PORT ?? 465),
    secure: process.env.SMTP_PORT === undefined || Number(process.env.SMTP_PORT) === 465,
    user: process.env.SMTP_USER ?? '',
    password: process.env.SMTP_PASSWORD ?? '',
    from: process.env.MAIL_FROM ?? '',
  };
}

export class EmailSender implements NotificationSender {
  private transporter: Transporter | null = null;

  constructor(private readonly config: EmailConfig) {}

  private transport(): Transporter {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: this.config.host,
        port: this.config.port,
        secure: this.config.secure,
        auth: { user: this.config.user, pass: this.config.password },
      });
    }
    return this.transporter;
  }

  async send(message: NotificationMessage): Promise<{ providerRef: string | null }> {
    // `recipient` peut être un téléphone si l'appelant a forcé le mauvais
    // canal : on ignore alors plutôt que d'envoyer une adresse invalide au
    // serveur SMTP (qui renverrait une erreur 501 et ferait échouer tout
    // l'envoi du lot).
    if (!message.recipient.includes('@')) {
      return Promise.resolve({ providerRef: null });
    }
    const info = await this.transport().sendMail({
      from: this.config.from,
      to: message.recipient,
      subject: message.subject ?? 'Notification Asuka',
      // Les templates sont écrits en texte brut (avec des sauts de ligne) :
      // le message reste lisible partout, y compris dans les terminaux et les
      // clients mail en texte seul.
      text: message.body,
    });
    // `messageId` est la référence à tracer dans notification_deliveries.
    return { providerRef: info.messageId ?? null };
  }
}
