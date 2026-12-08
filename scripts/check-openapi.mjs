#!/usr/bin/env node
/**
 * check-openapi.mjs — API Contract Guardian (phase 8, fin-E1)
 *
 * Avant cette phase, ce script pointait sur `packages/api-contracts/
 * openapi.yaml`, un chemin qui n'a jamais existé (le spec réel vit sous
 * `packages/api-contracts/openapi/sync.yaml`) — il sortait donc toujours en
 * succès silencieux (`existsSync` faux → exit 0), sans jamais rien vérifier.
 * La « vérification » elle-même ne faisait que compter des lignes
 * ressemblant à des routes, sans comparer à l'API réelle.
 *
 * Portée : `packages/api-contracts` documente UNIQUEMENT le protocole de
 * synchronisation hors-ligne (`/api/v1/sync/*`, voir openapi/sync.yaml) —
 * pas l'ensemble de la surface REST de l'API (190+ routes réparties sur ~25
 * contrôleurs). Vérifier CETTE portée réelle plutôt que prétendre couvrir
 * toute l'API : chaque chemin déclaré dans `paths:` doit avoir sa méthode
 * correspondante dans SyncController (apps/api/src/sync/sync.controller.ts).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const contractPath = path.join(ROOT, 'packages/api-contracts/openapi/sync.yaml');
const controllerPath = path.join(ROOT, 'apps/api/src/sync/sync.controller.ts');

if (!fs.existsSync(contractPath)) {
  console.error(`[api-contract] Spec introuvable : ${contractPath}`);
  process.exit(1);
}
if (!fs.existsSync(controllerPath)) {
  console.error(`[api-contract] Contrôleur introuvable : ${controllerPath}`);
  process.exit(1);
}

const spec = fs.readFileSync(contractPath, 'utf-8');
const controller = fs.readFileSync(controllerPath, 'utf-8');

// Chemins déclarés dans `paths:` (ex. "  /sync/push:") et leurs méthodes
// imbriquées (ex. "    post:") — indentation fixe du spec, pas un vrai
// parseur YAML (évite une dépendance pour un fichier de 4 routes).
const pathBlocks = [...spec.matchAll(/^ {2}(\/sync\/[^\s:]+):\n((?: {4}\w.*\n?)+)/gm)];
if (pathBlocks.length === 0) {
  console.error('[api-contract] Aucun chemin /sync/* trouvé dans le spec — vérifier son format.');
  process.exit(1);
}

const nestMethodDecorator = { get: 'Get', post: 'Post', patch: 'Patch', put: 'Put', delete: 'Delete' };
let missing = [];
let checked = 0;

for (const [, specPath, block] of pathBlocks) {
  // Chemin OpenAPI (ex. /sync/catalog/{type}) -> suffixe de route Nest (ex. catalog/:type)
  const nestSuffix = specPath
    .replace(/^\/sync\//, '')
    .replace(/\{([^}]+)\}/g, ':$1');
  const methods = [...block.matchAll(/^ {4}(get|post|patch|put|delete):/gm)].map(m => m[1]);
  for (const method of methods) {
    checked += 1;
    const decorator = nestMethodDecorator[method];
    // Le chemin vide ('' pour /sync/push -> 'push') ou avec params doit
    // apparaître littéralement dans un décorateur @Get/@Post(...) du contrôleur.
    const needle = new RegExp(`@${decorator}\\(['"]${nestSuffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]\\)`);
    if (!needle.test(controller)) {
      missing.push(`${method.toUpperCase()} /api/v1${specPath}`);
    }
  }
}

if (missing.length > 0) {
  console.error('[api-contract] Routes documentées dans sync.yaml mais absentes de SyncController :');
  for (const m of missing) console.error(`  - ${m}`);
  process.exit(1);
}

console.log(`[api-contract] ${checked} route(s) sync.yaml vérifiée(s) contre SyncController — toutes présentes.`);
