#!/usr/bin/env node
// Base modèle « asuka_template » (PLAN-P2-template, phase 2 du plan ERP
// global) : rejoue toutes les migrations, jamais de données métier. Chaque
// nouvelle IMF est créée par COPIE de cette base (CREATE DATABASE ... TEMPLATE).
//
// Usage : ASUKA_BASE_URL=postgres://user:pass@host:port node scripts/template.mjs
//
// ⚠️ Avant une création d'IMF, le modèle doit être à la dernière migration :
// create-establishment.mjs le vérifie et refuse sinon plutôt que de créer une
// IMF en retard.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { requireExplicitDatabase } from '../../../scripts/assert-test-database.mjs';

import { TEMPLATE_DATABASE } from './lib/constants.mjs';
import { applyMigrations } from './lib/migrate-runner.mjs';
import { connectionStringFor } from './lib/targets.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

const BASE_URL = requireExplicitDatabase({
  url: process.env.ASUKA_BASE_URL,
  name: 'ASUKA_BASE_URL',
});

async function main() {
  const templateUrl = connectionStringFor(BASE_URL, TEMPLATE_DATABASE);
  const { applied } = await applyMigrations({
    connectionString: templateUrl,
    migrationsDir: MIGRATIONS_DIR,
  });
  console.log(
    applied.length
      ? `✅ ${TEMPLATE_DATABASE} : ${applied.length} migration(s) appliquée(s)`
      : `✅ ${TEMPLATE_DATABASE} à jour (0 migration)`
  );
}

main().catch(err => {
  console.error('✗', err.message);
  console.error(
    `  Astuce : si « ${TEMPLATE_DATABASE} » n'existe pas encore sur le serveur, créez-la d'abord ` +
      `(CREATE DATABASE ${TEMPLATE_DATABASE};) avec un rôle superuser, puis relancez ce script.`
  );
  process.exit(1);
});
