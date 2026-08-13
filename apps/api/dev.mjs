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
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const distMain = join(root, 'dist', 'main.js');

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
