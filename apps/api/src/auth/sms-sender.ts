// Livraison des codes OTP par SMS (docs/plan-finalisation.md A1).
//
// Adaptateur HTTP GÉNÉRIQUE : il poste un JSON `{ to, from, message }` à l'URL du
// fournisseur. Le fournisseur n'est pas encore choisi ; quand il le sera, seul le
// corps ou les en-têtes de `buildRequest` sont à ajuster, le reste (reprises,
// délai, journalisation sans secret) est acquis.
//
// Configuration (variables d'environnement) :
//   SMS_PROVIDER_URL   URL de l'API du fournisseur — active l'adaptateur ;
//   SMS_API_KEY        clé d'API ;
//   SMS_AUTH_HEADER    en-tête qui porte la clé (défaut : « Authorization »,
//                      valeur « Bearer <clé> » ; sinon la clé brute) ;
//   SMS_SENDER_ID      nom d'expéditeur affiché (défaut : « Asuka ») ;
//   SMS_TIMEOUT_MS     délai par tentative (défaut : 5000) ;
//   SMS_MAX_RETRIES    reprises après un échec réseau, 429 ou 5xx (défaut : 2).
//
// Règle de sécurité : le code OTP ne sort JAMAIS dans un journal ou un message
// d'erreur (plan-conformite.md V-05). Seuls le statut HTTP et le canal sont tracés.
import { OTP_TTL_SECONDS, type OtpSender } from './otp.js';

export class SmsDeliveryError extends Error {
  constructor(
    readonly status: number | null,
    readonly attempts: number
  ) {
    super(
      status === null
        ? `Envoi SMS impossible (réseau) après ${attempts} tentative(s).`
        : `Envoi SMS refusé par le fournisseur (HTTP ${status}) après ${attempts} tentative(s).`
    );
    this.name = 'SmsDeliveryError';
  }
}

export interface SmsConfig {
  url: string;
  apiKey?: string;
  authHeader?: string;
  senderId?: string;
  timeoutMs?: number;
  maxRetries?: number;
  /** Pause entre deux tentatives (ms) ; injectable pour les tests. */
  backoffMs?: number;
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function messageFor(code: string): string {
  const minutes = Math.round(OTP_TTL_SECONDS / 60);
  return `Asuka : votre code de connexion est ${code}. Il expire dans ${minutes} minutes. Ne le communiquez à personne.`;
}

export class HttpSmsSender implements OtpSender {
  constructor(private readonly config: SmsConfig) {}

  private buildRequest(recipient: string, code: string): { headers: HeadersInit; body: string } {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.config.apiKey) {
      const name = this.config.authHeader ?? 'Authorization';
      headers[name] =
        name.toLowerCase() === 'authorization'
          ? `Bearer ${this.config.apiKey}`
          : this.config.apiKey;
    }
    const body = JSON.stringify({
      to: recipient,
      from: this.config.senderId ?? 'Asuka',
      message: messageFor(code),
    });
    return { headers, body };
  }

  async send({
    recipient,
    code,
  }: {
    recipient: string;
    purpose: string;
    code: string;
  }): Promise<void> {
    const max = (this.config.maxRetries ?? 2) + 1;
    const timeout = this.config.timeoutMs ?? 5000;
    let lastStatus: number | null = null;

    for (let attempt = 1; attempt <= max; attempt += 1) {
      try {
        const { headers, body } = this.buildRequest(recipient, code);
        const res = await fetch(this.config.url, {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(timeout),
        });
        if (res.ok) return;
        lastStatus = res.status;
        // Refus définitif (clé invalide, numéro refusé…) : inutile de réessayer.
        if (res.status < 500 && res.status !== 429) throw new SmsDeliveryError(res.status, attempt);
      } catch (err) {
        if (err instanceof SmsDeliveryError) throw err;
        lastStatus = null; // réseau, délai dépassé
      }
      if (attempt < max) await sleep((this.config.backoffMs ?? 300) * 3 ** (attempt - 1));
    }
    throw new SmsDeliveryError(lastStatus, max);
  }
}

/** Choisit le canal OTP selon l'environnement : SMS si un fournisseur est
 *  configuré, sinon `undefined` (le canal console par défaut reste en place). */
export function buildOtpSender(env: NodeJS.ProcessEnv = process.env): OtpSender | undefined {
  const url = env.SMS_PROVIDER_URL?.trim();
  if (!url) return undefined;
  return new HttpSmsSender({
    url,
    apiKey: env.SMS_API_KEY,
    authHeader: env.SMS_AUTH_HEADER,
    senderId: env.SMS_SENDER_ID,
    timeoutMs: Number(env.SMS_TIMEOUT_MS) || undefined,
    maxRetries: env.SMS_MAX_RETRIES !== undefined ? Number(env.SMS_MAX_RETRIES) : undefined,
  });
}

/** Garde-fail-fast (RG-Q1-FAILFAST, plan-rg-decisions.md §1) : lève si
 *  l'environnement est `production` sans passerelle SMS configurée.
 *  Fonction pure et testable — `main.ts` l'appelle au démarrage. */
export function assertSmsGatewayConfigured(
  env: NodeJS.ProcessEnv = process.env,
  senderConfigured = Boolean(env.SMS_PROVIDER_URL?.trim())
): void {
  if (env.NODE_ENV === 'production' && !senderConfigured) {
    throw new Error(
      'SMS_PROVIDER_URL est obligatoire en production (RG-Q1-FAILFAST) : ' +
        'aucune passerelle SMS configurée, le serveur refuse de démarrer.'
    );
  }
}
