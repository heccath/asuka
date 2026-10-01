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

interface PgLikeError {
  code?: unknown;
  message?: unknown;
  cause?: unknown;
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
