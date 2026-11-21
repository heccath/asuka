// Normalisation des numéros de téléphone au format E.164 (`+22177…`).
//
// Pourquoi : l'identité d'un client ou d'un utilisateur passe par son numéro
// (connexion OTP, index uniques `clients_phone_key` / `users_phone_key`). Sans
// forme canonique, « +221 77 123 45 67 » et « +22177 1234567 » sont deux valeurs
// distinctes : l'unicité est contournable et la même personne peut avoir deux
// fiches (plan-conformite.md V-02, décision RG n°2).
//
// La même règle est écrite en SQL dans la migration 0066 (`app_normalize_phone`)
// pour reprendre les données existantes : les deux doivent rester alignées.

/** Indicatif appliqué aux numéros saisis en format national (sans « + »). */
export function defaultCountryCode(): string {
  return (process.env.DEFAULT_PHONE_COUNTRY_CODE ?? '221').replace(/\D/g, '');
}

/**
 * Rend le numéro au format E.164, ou `null` s'il est inutilisable.
 *
 * Règles :
 *  - espaces, points, tirets et parenthèses sont ignorés ;
 *  - `00…` équivaut à `+…` ;
 *  - un numéro sans « + » est considéré national : on retire un éventuel « 0 »
 *    de tête, on exige au moins 8 chiffres, puis on préfixe l'indicatif par défaut ;
 *  - le résultat compte 8 à 15 chiffres et ne commence pas par 0.
 */
export function normalizePhone(raw: string, countryCode = defaultCountryCode()): string | null {
  if (typeof raw !== 'string') return null;
  let s = raw.trim().replace(/[\s.\-()]/g, '');
  if (s === '') return null;

  if (s.startsWith('00')) s = `+${s.slice(2)}`;

  let digits: string;
  if (s.startsWith('+')) {
    digits = s.slice(1);
  } else {
    const national = s.replace(/^0/, '');
    // Un numéro national compte au moins 8 chiffres (UEMOA : 8 à 10). Sans ce
    // plancher, « 12345 » deviendrait « +22112345 », valide en apparence.
    if (national.length < 8) return null;
    digits = `${countryCode}${national}`;
  }

  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return `+${digits}`;
}
