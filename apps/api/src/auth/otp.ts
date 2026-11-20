// OTP (security.md §8.1) : code à 6 chiffres, TTL court, haché en base
// (otp_codes.code_hash — jamais en clair), nombre d'essais limité.
import { createHash, randomInt } from 'node:crypto';

export const OTP_LENGTH = 6;
export const OTP_TTL_SECONDS = 300; // 5 minutes
export const OTP_MAX_ATTEMPTS = 5;

export function generateOtpCode(): string {
  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
}

export function hashOtpCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/** Canal de livraison du code. Le socle envoie par console (pas de passerelle
 *  SMS en place) — l'interface permet d'injecter un vrai fournisseur (SMS /
 *  mobile money) sans toucher au service (voir integrations.md §7). */
export interface OtpSender {
  send(params: { recipient: string; purpose: string; code: string }): Promise<void>;
}

export class ConsoleOtpSender implements OtpSender {
  send({
    recipient,
    purpose,
    code,
  }: {
    recipient: string;
    purpose: string;
    code: string;
  }): Promise<void> {
    // Jamais de code en clair hors développement (plan-conformite.md V-05) :
    // en production, sans passerelle SMS injectée (setOtpSender), le code n'est
    // PAS livré — on le signale sans le journaliser.
    if (process.env.NODE_ENV === 'production') {
      console.log(`[OTP] aucune passerelle SMS configurée : code ${purpose} non livré.`);
      return Promise.resolve();
    }
    console.log(`[OTP dev] purpose=${purpose} → ${recipient} : ${code}`);
    return Promise.resolve();
  }
}

let sender: OtpSender = new ConsoleOtpSender();

/** Injection du canal OTP (tests). */
export function setOtpSender(s: OtpSender): void {
  sender = s;
}

export function getOtpSender(): OtpSender {
  return sender;
}
