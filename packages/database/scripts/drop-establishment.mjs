#!/usr/bin/env node
// Suppression d'une IMF de test (jamais une IMF de production — PLAN-P2-create).
// Usage :
//   RESET_CONFIRM=<slug> ASUKA_CONTROL_URL=... ASUKA_BASE_URL=... \
//     node scripts/drop-establishment.mjs --slug imf-test-a
import pg from 'pg';

import { requireExplicitDatabase } from '../../../scripts/assert-test-database.mjs';

import { connectionStringFor, getEstablishment } from './lib/targets.mjs';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--slug') out.slug = argv[++i];
  }
  return out;
}

async function main() {
  const { slug } = parseArgs(process.argv.slice(2));
  if (!slug) throw new Error('Usage : drop-establishment.mjs --slug <slug>');

  const CONTROL_URL = requireExplicitDatabase({
    url: process.env.ASUKA_CONTROL_URL,
    name: 'ASUKA_CONTROL_URL',
  });
  const BASE_URL = requireExplicitDatabase({
    url: process.env.ASUKA_BASE_URL,
    name: 'ASUKA_BASE_URL',
  });

  const est = await getEstablishment(CONTROL_URL, slug);
  if (!est) throw new Error(`IMF inconnue dans le registre : « ${slug} »`);
  if (est.status === 'actif') {
    throw new Error(
      `IMF « ${slug} » active — suspendez-la d'abord (statut suspendu) avant toute suppression.`
    );
  }
  if (process.env.RESET_CONFIRM !== slug) {
    throw new Error(
      `Suppression destructrice refusée sans confirmation explicite : relancez avec RESET_CONFIRM=${slug}.`
    );
  }

  const maint = new pg.Client({ connectionString: connectionStringFor(BASE_URL, 'postgres') });
  await maint.connect();
  try {
    await maint.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [est.database_name]
    );
    await maint.query(`DROP DATABASE IF EXISTS ${quoteIdent(est.database_name)}`);
  } finally {
    await maint.end();
  }

  const control = new pg.Client({ connectionString: CONTROL_URL });
  await control.connect();
  try {
    await control.query('DELETE FROM establishments WHERE slug = $1', [slug]);
  } finally {
    await control.end();
  }

  console.log(`✅ IMF « ${slug} » (base « ${est.database_name} ») supprimée.`);
}

function quoteIdent(ident) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(ident)) throw new Error(`Nom de base invalide : « ${ident} ».`);
  return ident;
}

main().catch(err => {
  console.error('✗', err.message);
  process.exit(1);
});
