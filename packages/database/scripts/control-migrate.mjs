#!/usr/bin/env node
// Migrations de la base de contrôle « asuka_control » (PLAN-P1-registre).
// Usage : ASUKA_CONTROL_URL=postgres://... node scripts/control-migrate.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { requireExplicitDatabase } from '../../../scripts/assert-test-database.mjs';

import { applyMigrations } from './lib/migrate-runner.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTROL_DIR = path.join(__dirname, '..', 'control');

const CONTROL_URL = requireExplicitDatabase({
  url: process.env.ASUKA_CONTROL_URL,
  name: 'ASUKA_CONTROL_URL',
});

applyMigrations({ connectionString: CONTROL_URL, migrationsDir: CONTROL_DIR })
  .then(({ applied }) => {
    console.log(
      applied.length
        ? `✅ ${applied.length} migration(s) de contrôle appliquée(s) : ${applied.join(', ')}`
        : '✅ asuka_control à jour (0 migration)'
    );
  })
  .catch(err => {
    console.error('✗', err.message);
    process.exit(1);
  });
