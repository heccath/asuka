// Runtime de dev API (SP21-T1, ADR-006).
//
// Pourquoi ne plus utiliser `tsx watch` : la DI de NestJS repose sur les
// métadonnées de décorateurs (`design:paramtypes`, emitDecoratorMetadata)
// que le transform esbuild de tsx n'émet PAS (vérifié empiriquement) — les
// providers injectés échoueraient au démarrage. On compile donc avec `tsc`
// (qui émet les métadonnées) et on relance avec `node --watch` à chaque
// recompilation.
//
// Séquencement (important) : la compilation initiale est faite en SYNCHRONE
// avant de lancer les watchers — sinon `node --watch` démarre dès que
// dist/main.js existe et redémarre pendant que tsc finit d'émettre le reste
// de dist/ (l'API est brièvement down → ECONNRESET sur les premières requêtes).
//
// Usage : `yarn dev` (via apps/api/package.json). Arrêt : Ctrl+C.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const distMain = join(root, 'dist', 'main.js');

/**
 * Charge `apps/api/.env` et l'applique au process.
 *
 * ⚠️ Pourquoi ce parseur existe : l'API ne charge AUCUN fichier .env (ni
 * dotenv, ni `--env-file`). Les variables viennent de l'environnement du shell,
 * qui hérite du `.env` racine — où `NODE_ENV=production` est impératoire (le
 * build Next 16 échoue au prerender avec `development`, cf. .env racine et
 * docs/contributing.md).
 *
 * Conséquence observée sans ce correctif : `yarn dev` démarre l'API en
 * production, qui refuse de tourner sans `JWT_SECRET` :
 *   « Error: JWT_SECRET est obligatoire en production. »
 *
 * `apps/api/.env` existe justement pour casser ce décalage (il déclare
 * `NODE_ENV=development`). On l'applique donc ici, SANS écraser les variables
 * déjà présentes dans le shell : une surcharge explicite
 * (`$env:NODE_ENV=...; yarn dev`) reste prioritaire.
 */
function applyDotEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

applyDotEnv(join(root, '.env'));

// `tokens.ts` refuse de démarrer en production sans JWT_SECRET. En dev on
// fournit une valeur de développement par défaut pour que `yarn dev` fonctionne
// sans configuration préalable (la vraie valeur reste dans apps/api/.env).
if (process.env.NODE_ENV !== 'production' && !process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'dev-local-only-not-for-production-asuka';
}

// Commandes yarn en chaîne unique + shell:true (sans tableau d'args) :
//  - compatible Windows (.cmd Yarn 4 — nécessite cmd.exe) et POSIX ;
//  - évite le DeprecationWarning Node « args with shell option true ».
const runYarn = command => spawn(command, { cwd: root, stdio: 'inherit', shell: true });

// 1) Compilation initiale complète (tsc synchrone) — les watchers ci-dessous
//    ne démarrent qu'une fois dist/ entièrement émis.
const build = spawnSync('yarn tsc', { cwd: root, stdio: 'inherit', shell: true });
if (build.status !== 0) {
  // eslint-disable-next-line no-console
  console.error('Compilation initiale échouée (tsc) — voir les logs ci-dessus.');
  process.exit(build.status ?? 1);
}
if (!existsSync(distMain)) {
  // eslint-disable-next-line no-console
  console.error('dist/main.js introuvable après compilation tsc.');
  process.exit(1);
}

// 2) tsc --watch en arrière-plan (recompilations futures).
const tsc = runYarn('yarn tsc --watch --preserveWatchOutput');

// 3) node --watch : relance à chaque recompilation de dist/. --watch-preserve-
//    output garde la sortie des redémarrages (les logs Nest ne sont pas effacés).
//    Pas de shell : process.execPath direct (l'env PnP est hérité du parent).
const runner = spawn(process.execPath, ['--watch', '--watch-preserve-output', 'dist/main.js'], {
  cwd: root,
  stdio: 'inherit',
});

const stop = () => {
  runner.kill();
  tsc.kill();
};
process.on('SIGINT', () => {
  stop();
  process.exit(0);
});
process.on('SIGTERM', stop);
runner.on('exit', code => {
  tsc.kill();
  process.exit(code ?? 0);
});
