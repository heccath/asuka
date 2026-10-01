// Reconnaissance des erreurs PostgreSQL remontées par Drizzle.
//
// Drizzle encapsule l'erreur du driver dans `err.cause` : le SQLSTATE
// n'est donc pas sur l'erreur de surface. Détecter un doublon en regardant
// `err.code` ne fonctionne pas — c'est ce qui faisait remonter des 409
// attendus en 500 (cf. groups.controller.addMember).
//
// Ce module centralise la reconnaissance, déjà écrite à deux endroits
// (kyc.controller, groups.controller) et facile à réécrire divergemment.

/** SQLSTATE : violation de contrainte d'unicité. */
export const SQLSTATE_UNIQUE_VIOLATION = '23505';

/** SQLSTATE : violation de clé étrangère. */
export const SQLSTATE_FOREIGN_KEY_VIOLATION = '23503';

/** SQLSTATE : paramètre invalide — `RAISE EXCEPTION` métier des fonctions SQL. */
export const SQLSTATE_INVALID_PARAMETER = '22023';

/** SQLSTATE : privilège insuffisant — `RAISE EXCEPTION` des garde-fous SQL. */
export const SQLSTATE_INSUFFICIENT_PRIVILEGE = '42501';

/**
 * Remonte le SQLSTATE PostgreSQL à travers les `cause` imbriquées de Prisma.
 *
 * `prisma.$queryRaw` ne propage pas le SQLSTATE : il renvoie une erreur
 * applicative `P2010` dont le SQLSTATE réel est enfoui dans `meta` /
 * `cause.code`. Sans ce helper, les `RAISE EXCEPTION` des fonctions SQL
 * devenaient des 500 « Erreur interne. » au lieu d'un refus métier 400/403.
 */
export function pgErrorCode(err: unknown): string | undefined {
  let cur: PgLikeError | undefined = err as PgLikeError | undefined;
  for (let depth = 0; cur && depth < 5; depth += 1) {
    // Meta de Prisma : { code: 'P2010', meta: { code: '22023', message } }.
    const meta = cur.meta as { code?: unknown } | undefined;
    if (typeof meta?.code === 'string' && /^\d{5}$/.test(meta.code)) {
      return meta.code;
    }
    if (typeof cur.code === 'string' && /^\d{5}$/.test(cur.code)) return cur.code;
    cur = cur.cause as PgLikeError | undefined;
  }
  return undefined;
}

/**
 * Message métier d'une `RAISE EXCEPTION` SQL, à l'intérieur des parenthèses
 * du format PostgreSQL :
 *   `Impossible de s'impersonner soi-même.`
 *   `La relation « x » n'existe pas`
 *
 * Renvoie `undefined` si le message n'est pas de cette forme — l'appelant
 * retombe alors sur un libellé générique.
 */
export function pgErrorMessage(err: unknown): string | undefined {
  let cur: PgLikeError | undefined = err as PgLikeError | undefined;
  for (let depth = 0; cur && depth < 5; depth += 1) {
    const meta = cur.meta as { message?: unknown } | undefined;
    const raw =
      (typeof meta?.message === 'string' && meta.message) ||
      (typeof cur.message === 'string' && cur.message) ||
      '';
    // La dernière occurrence gagne : Prisma préfixe le message d'un contexte
    // (« Erreur lors de la requête … »), la cause porte le vrai texte.
    const matches = raw.match(/\(([^()]+)\)\s*$/);
    const text = matches?.[1] ?? (raw.trim() || undefined);
    if (!text) {
      cur = cur.cause as PgLikeError | undefined;
      continue;
    }
    // PostgreSQL préfixe les RAISE EXCEPTION d'un « ERREUR: » (ou « ERROR: »
    // sur une base anglophone) — inutile dans une réponse JSON déjà typée.
    const cleaned = text.replace(/^(ERREUR|ERROR)\s*:\s*/i, '').trim();
    if (cleaned.length > 0 && cleaned.length < 200) return cleaned;
    cur = cur.cause as PgLikeError | undefined;
  }
  return undefined;
}

interface PgLikeError {
  code?: unknown;
  message?: unknown;
  cause?: unknown;
  /** `prisma.$queryRaw` range le SQLSTATE et le message du serveur ici. */
  meta?: unknown;
}

/**
 * `true` si `err` — ou l'une de ses causes imbriquées — est une violation
 * d'unicité PostgreSQL.
 *
 * Le SQLSTATE est le signal fiable. Le libellé du message n'est qu'un
 * filet de sécurité : sa formulation dépend de la locale du serveur
 * (français sur une base française, anglais ailleurs), d'où les deux
 * variantes dans le motif.
 */
export function isUniqueViolation(err: unknown): boolean {
  let cur: PgLikeError | undefined = err as PgLikeError | undefined;
  // La chaîne `cause` est courte en pratique ; la borne évite une boucle
  // infinie sur une erreur circulaire.
  for (let depth = 0; cur && depth < 5; depth += 1) {
    if (cur.code === SQLSTATE_UNIQUE_VIOLATION) return true;
    const msg = typeof cur.message === 'string' ? cur.message : '';
    if (/duplicate key|valeur dupliqu|contrainte unique|unique constraint/i.test(msg)) {
      return true;
    }
    cur = cur.cause as PgLikeError | undefined;
  }
  return false;
}

/** `true` si `err` (ou une cause) viole une clé étrangère. */
export function isForeignKeyViolation(err: unknown): boolean {
  let cur: PgLikeError | undefined = err as PgLikeError | undefined;
  for (let depth = 0; cur && depth < 5; depth += 1) {
    if (cur.code === SQLSTATE_FOREIGN_KEY_VIOLATION) return true;
    const msg = typeof cur.message === 'string' ? cur.message : '';
    if (/violates foreign key|violation de clé étrangère|foreign key constraint/i.test(msg)) {
      return true;
    }
    cur = cur.cause as PgLikeError | undefined;
  }
  return false;
}

// ============================================================================
