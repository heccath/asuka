// Garde partagée pour toute commande qui écrit en base (tests API, E2E, scripts de base).
//
// Contrôles communs à toutes les cibles (les deux fonctions ci-dessous) :
//   - URL postgres valide, présente ;
//   - hôte local seulement (localhost, 127.0.0.1, [::1]) ;
//   - port EXPLICITE (le défaut libpq est 5432) ;
//   - aucune surcharge : pas de paramètre host/port/dbname dans l'URL, pas de
//     PGHOST/PGPORT/PGDATABASE dans l'environnement (libpq les applique) ;
//   - le port 5432 (base d'un autre projet sur cette machine) est refusé.
//
// Règles propres :
//   - assertTestDatabase (suites qui PURGENT) : le nom de base finit par _test,
//     et DATABASE_URL / APP_DATABASE_URL visent la même base ;
//   - requireExplicitDatabase (scripts de base) : pas de repli, cible explicite.
//     Le nom n'est pas imposé (la recette « asuka » est une cible légitime en dev),
//     mais toute réinitialisation du schéma exige RESET_CONFIRM=<nom de la base>.
//
// Bypass unique : l'environnement GitHub Actions (CI=true ET GITHUB_ACTIONS=true).
// Une simple variable CI exportée dans un shell ne suffit pas.
const PROTECTED_PORT = '5432';
const DISPOSABLE_SUFFIX = '_test';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const OVERRIDE_PARAMS = ['host', 'port', 'dbname'];
const OVERRIDE_ENV = ['PGHOST', 'PGPORT', 'PGDATABASE'];

function isGithubActions(env) {
  return env.CI === 'true' && env.GITHUB_ACTIONS === 'true';
}

/** Contrôles communs. Retourne le nom de la base visée. */
function checkTarget(key, raw, env) {
  if (!raw) {
    throw new Error(`${key} absent : définissez une cible explicite (voir apps/api/.env.test.example).`);
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${key} n'est pas une URL valide.`);
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) {
    throw new Error(`${key} : protocole inattendu (${url.protocol}).`);
  }
  for (const param of OVERRIDE_PARAMS) {
    if (url.searchParams.has(param)) {
      throw new Error(`${key} : le paramètre « ${param} » peut surcharger la cible. Refus.`);
    }
  }
  for (const variable of OVERRIDE_ENV) {
    if (env[variable]) {
      throw new Error(`${variable} est défini et peut surcharger la cible. Refus.`);
    }
  }
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error(`${key} : hôte « ${url.hostname} » non local. Refus.`);
  }
  if (!url.port) {
    throw new Error(`${key} : port explicite requis (le port par défaut est ${PROTECTED_PORT}).`);
  }
  if (url.port === PROTECTED_PORT && !isGithubActions(env)) {
    throw new Error(`${key} pointe sur le port ${PROTECTED_PORT} (base d'un autre projet). Refus.`);
  }
  return decodeURIComponent(url.pathname.replace(/^\//, ''));
}

/**
 * Suites qui purgent les données (vitest API, E2E).
 * @param {{ env?: Record<string, string | undefined>, urls: Record<string, string | undefined> }} input
 * @returns {string | null} le nom de la base de test, ou null sous GitHub Actions
 */
export function assertTestDatabase({ env = process.env, urls }) {
  if (isGithubActions(env)) return null;
  const names = ['DATABASE_URL', 'APP_DATABASE_URL'].map(key => {
    const name = checkTarget(key, urls[key], env);
    if (!name.endsWith(DISPOSABLE_SUFFIX)) {
      throw new Error(`${key} vise la base « ${name} ». Seules les bases *_test sont autorisées.`);
    }
    return name;
  });
  if (new Set(names).size !== 1) {
    throw new Error('DATABASE_URL et APP_DATABASE_URL visent des bases différentes. Refus.');
  }
  return names[0];
}

/**
 * Scripts de base (migrate, seed, seed-otp, audit) : cible explicite et contrôlée.
 * @param {{ env?: Record<string, string | undefined>, url: string | undefined, name: string }} input
 * @returns {string} l'URL retenue
 */
export function requireExplicitDatabase({ env = process.env, url, name }) {
  checkTarget(name, url, env);
  return url;
}

/**
 * Réinitialisation du schéma (migrate --reset, donc db:reset) : confirmation
 * explicite du nom de la base, pour éviter un DROP SCHEMA par accident.
 * @param {{ env?: Record<string, string | undefined>, url: string, name: string }} input
 */
export function assertResetConfirmed({ env = process.env, url, name }) {
  const dbName = checkTarget(name, url, env);
  if (env.RESET_CONFIRM !== dbName) {
    throw new Error(
      `Réinitialisation refusée : pour effacer le schéma de « ${dbName} », relancez avec RESET_CONFIRM=${dbName}.`
    );
  }
  return dbName;
}
