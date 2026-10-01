// Liens publics du back-office, envoys dans les emails.
//
// L'API ne connait que son propre hote (`localhost:4004`) : le lien doit
// pointer vers le FRONT Next, sinon l'utilisateur atterrit sur l'API.
// `WEB_URL` est donc requis en production — d'ou une valeur de repli sur le
// port 3004 (convention du dépôt), signalée par un avertissement au premier
// appel.
let warned = false;

/** Base du front sans slash final : `http://localhost:3004`. */
export function webBaseUrl(): string {
  const raw = process.env.WEB_URL ?? 'http://localhost:3004';
  const base = raw.replace(/\/+$/, '');
  if (!process.env.WEB_URL && !warned) {
    console.warn(
      `[notif] WEB_URL non défini — liens d'email construits sur ${base}. Renseignez WEB_URL pour la production.`
    );
    warned = true;
  }
  return base;
}

/** Page de connexion. */
export function loginUrl(): string {
  return `${webBaseUrl()}/login`;
}

/**
 * Page de définition de mot de passe d'une invitation.
 *
 * Le jeton EST le secret : ne jamais le journaliser, ni le mettre dans un
 * paramètre de suivi. Le TTL (7 jours) est appliqué par la base
 * (`invite_expires_at`).
 */
export function inviteUrl(token: string): string {
  return `${webBaseUrl()}/invite?token=${encodeURIComponent(token)}`;
}
