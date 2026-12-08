#!/usr/bin/env node
// Création scriptée d'une IMF (PLAN-P2-create, phase 2 du plan ERP global).
//
// Usage :
//   ASUKA_CONTROL_URL=postgres://.../asuka_control \
//   ASUKA_BASE_URL=postgres://user:pass@host:port \
//     node scripts/create-establishment.mjs --slug imf-2 --name "IMF Deux"
//
// Étapes (chacune journalisée, échec = arrêt avant la suivante) :
//   1. Valide le slug et vérifie qu'il est libre dans le registre ;
//   2. Vérifie que la base modèle (asuka_template) est à la dernière
//      migration — refuse sinon (une IMF ne doit jamais naître en retard) ;
//   3. CREATE DATABASE <nom> TEMPLATE asuka_template (copie intégrale : les
//      GRANTs posés par les migrations sont déjà dans le modèle, donc copiés
//      avec lui — aucun rejeu de droits nécessaire) ;
//   4. Rejoue les seeds de référence sur la nouvelle base ;
//   5. Vérifie les invariants (1 opérateur, matrice super_admin, rôles métier) ;
//   6. Inscrit l'IMF dans le registre, statut « essai ».
//
// La création du compte administrateur (invitation par e-mail,
// decisions-phase1.md §4) n'est PAS automatisée ici : elle dépend de l'API en
// cours d'exécution et de la passerelle SMTP. Ce script l'affiche comme
// prochaine étape manuelle.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import pg from 'pg';

import { requireExplicitDatabase } from '../../../scripts/assert-test-database.mjs';

import { SLUG_PATTERN, TEMPLATE_DATABASE } from './lib/constants.mjs';
import { checkOperatorInvariants } from './lib/invariants.mjs';
import { latestAppliedMigration, latestMigrationFile } from './lib/migrate-runner.mjs';
import { connectionStringFor, createEstablishment, getEstablishment } from './lib/targets.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');
const SEED_SCRIPT = path.join(__dirname, 'seed.mjs');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--slug') out.slug = argv[++i];
    else if (argv[i] === '--name') out.name = argv[++i];
    else if (argv[i] === '--database') out.database = argv[++i];
  }
  return out;
}

async function main() {
  const { slug, name, database } = parseArgs(process.argv.slice(2));
  if (!slug || !name) {
    throw new Error('Usage : create-establishment.mjs --slug <slug> --name "<nom affiché>"');
  }
  if (!SLUG_PATTERN.test(slug)) {
    throw new Error(
      `Slug invalide : « ${slug} » — lettres minuscules, chiffres et tirets, 3 à 32 caractères.`
    );
  }
  const databaseName = database ?? `asuka_imf_${slug.replace(/-/g, '_')}`;

  const CONTROL_URL = requireExplicitDatabase({
    url: process.env.ASUKA_CONTROL_URL,
    name: 'ASUKA_CONTROL_URL',
  });
  const BASE_URL = requireExplicitDatabase({
    url: process.env.ASUKA_BASE_URL,
    name: 'ASUKA_BASE_URL',
  });

  console.log(`[1/6] Vérification du slug « ${slug} »…`);
  const existing = await getEstablishment(CONTROL_URL, slug);
  if (existing) {
    throw new Error(`Slug déjà utilisé par « ${existing.display_name} » (${existing.status}).`);
  }

  console.log('[2/6] Vérification que le modèle est à jour…');
  const templateUrl = connectionStringFor(BASE_URL, TEMPLATE_DATABASE);
  const [templateVersion, latestFile] = await Promise.all([
    latestAppliedMigration(templateUrl),
    latestMigrationFile(MIGRATIONS_DIR),
  ]);
  if (templateVersion !== latestFile) {
    throw new Error(
      `Base modèle en retard (à ${templateVersion ?? '(vide)'}, attendu ${latestFile}) — ` +
        `lancez « node scripts/template.mjs » avant de créer une IMF.`
    );
  }

  console.log(`[3/6] Copie du modèle vers « ${databaseName} »…`);
  await createFromTemplate(BASE_URL, databaseName);

  console.log('[4/6] Seeds de référence…');
  const newDbUrl = connectionStringFor(BASE_URL, databaseName);
  await execFileAsync('node', [SEED_SCRIPT], {
    env: { ...process.env, DATABASE_URL: newDbUrl },
  });

  console.log('[5/6] Vérification des invariants…');
  const { ok, details } = await checkOperatorInvariants(newDbUrl);
  if (!ok) {
    throw new Error(`Invariants non respectés sur « ${databaseName} » : ${JSON.stringify(details)}`);
  }
  console.log(`  ok : ${JSON.stringify(details)}`);

  console.log('[6/6] Inscription dans le registre…');
  await createEstablishment(CONTROL_URL, { slug, databaseName, displayName: name });

  console.log(`✅ IMF « ${name} » (${slug}) créée, statut essai, base « ${databaseName} ».`);
  console.log(
    '   Prochaine étape manuelle : créer le compte administrateur par invitation ' +
      '(decisions-phase1.md §4) une fois l’API démarrée sur cette base.'
  );
}

/** CREATE DATABASE ... TEMPLATE depuis la base de maintenance (jamais depuis
 *  le modèle lui-même : on y est encore connecté pour la lire). Coupe
 *  d'abord les connexions existantes au modèle — PostgreSQL refuse la copie
 *  d'une base avec des sessions actives. */
async function createFromTemplate(baseUrl, databaseName) {
  const maint = new pg.Client({ connectionString: connectionStringFor(baseUrl, 'postgres') });
  await maint.connect();
  try {
    await maint.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [TEMPLATE_DATABASE]
    );
    await maint.query(`CREATE DATABASE ${quoteIdent(databaseName)} TEMPLATE ${TEMPLATE_DATABASE}`);
  } finally {
    await maint.end();
  }
}

/** Échappe un identifiant SQL (nom de base) — défense en profondeur : le nom
 *  vient du slug déjà validé par SLUG_PATTERN, mais `--database` est libre. */
function quoteIdent(ident) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(ident)) {
    throw new Error(`Nom de base invalide : « ${ident} ».`);
  }
  return ident;
}

main().catch(err => {
  console.error('✗', err.message);
  process.exit(1);
});
