// Mots de passe (security.md §2) : hachage bcrypt (bcryptjs — pur JS,
// compatible Yarn PnP) + politique de complexité minimale.
import bcrypt from 'bcryptjs';

export const BCRYPT_ROUNDS = 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

// Hachage « leurre » (mémorisé) : comparé quand l'identifiant est inconnu pour
// égaliser le temps de réponse du login (anti-énumération d'utilisateurs — §2).
let dummyHashPromise: Promise<string> | null = null;
export function getDummyHash(): Promise<string> {
  dummyHashPromise ??= bcrypt.hash('dummy-password-for-timing', BCRYPT_ROUNDS);
  return dummyHashPromise;
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/** Politique minimale de robustesse (security.md §2) — appliquée lors de la
 *  création/réinitialisation d'un mot de passe. Retourne la liste des erreurs. */
export function validatePassword(plain: string): string[] {
  const errors: string[] = [];
  if (plain.length < 8) {
    errors.push('Le mot de passe doit contenir au moins 8 caractères.');
  }
  if (!/[A-Z]/.test(plain)) {
    errors.push('Le mot de passe doit contenir au moins une majuscule.');
  }
  if (!/[a-z]/.test(plain)) {
    errors.push('Le mot de passe doit contenir au moins une minuscule.');
  }
  if (!/[0-9]/.test(plain)) {
    errors.push('Le mot de passe doit contenir au moins un chiffre.');
  }
  return errors;
}
