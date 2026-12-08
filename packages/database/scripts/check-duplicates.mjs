#!/usr/bin/env node
// Rapport de doublons avant migration (phase 9, PLAN-P5-*, fin-F5) —
// généralise le patron déjà écrit à la main pour un seul cas
// (audit-client-phones.sql, RG D2) en un script lançable sur N'IMPORTE
// QUELLE colonne candidate à une contrainte UNIQUE, sans `psql` (ce script
// Node ne dépend que de `pg`, déjà une dépendance du dépôt — `psql` n'est
// pas disponible dans tous les environnements d'exécution).
//
// AUCUNE ÉCRITURE : uniquement des SELECT. Ne remplace pas l'arbitrage
// humain (fusionner deux fiches, ou confirmer qu'un numéro est
// légitimement partagé) — il le PRÉCÈDE, en listant ce qu'il y a à
// arbitrer avant de poser une contrainte qui échouerait sinon.
//
// Usage :
//   DATABASE_URL=postgres://... node packages/database/scripts/check-duplicates.mjs
//   DATABASE_URL=postgres://... node packages/database/scripts/check-duplicates.mjs --table clients --column phone
import { Client } from 'pg';

import { requireExplicitDatabase } from '../../../scripts/assert-test-database.mjs';

// Colonnes qui PORTENT DÉJÀ une contrainte d'unicité partielle (WHERE
// deleted_at IS NULL, etc.) ou qui en appellent une par construction
// (identifiants métier censés être uniques). Point de départ raisonnable,
// pas exhaustif — `--table`/`--column` couvre tout le reste au cas par cas.
const DEFAULT_CHECKS = [
  { table: 'clients', column: 'phone', where: `deleted_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> ''` },
  { table: 'users', column: 'email', where: `deleted_at IS NULL AND email IS NOT NULL AND email <> ''` },
  { table: 'users', column: 'phone', where: `deleted_at IS NULL AND phone IS NOT NULL AND phone <> ''` },
  { table: 'contracts', column: 'contract_no', where: `deleted_at IS NULL` },
  { table: 'products', column: 'code', where: null },
];

function parseArgs(argv) {
  const table = argv.includes('--table') ? argv[argv.indexOf('--table') + 1] : null;
  const column = argv.includes('--column') ? argv[argv.indexOf('--column') + 1] : null;
  return { table, column };
}

async function reportFor(client, { table, column, where }) {
  const exists = await client.query(
    `SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`,
    [table, column]
  );
  if (exists.rows.length === 0) {
    console.log(`  (ignoré : ${table}.${column} n'existe pas sur cette base)`);
    return 0;
  }
  const clause = where ? `WHERE ${where}` : '';
  const rows = await client.query(`
    SELECT ${column} AS value, count(*)::int AS occurrences, array_agg(id::text) AS ids
      FROM ${table}
      ${clause}
     GROUP BY ${column}
    HAVING count(*) > 1
     ORDER BY occurrences DESC
     LIMIT 50
  `);
  if (rows.rows.length === 0) {
    console.log(`  OK — aucun doublon sur ${table}.${column}`);
    return 0;
  }
  console.log(`  ⚠️  ${rows.rows.length} valeur(s) dupliquée(s) sur ${table}.${column} :`);
  for (const r of rows.rows) {
    console.log(`     - "${r.value}" × ${r.occurrences} (ids: ${r.ids.join(', ')})`);
  }
  return rows.rows.length;
}

async function main() {
  const DATABASE_URL = requireExplicitDatabase({ url: process.env.DATABASE_URL, name: 'DATABASE_URL' });
  const { table, column } = parseArgs(process.argv.slice(2));
  const checks = table && column ? [{ table, column, where: null }] : DEFAULT_CHECKS;

  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  let totalGroups = 0;
  try {
    for (const check of checks) {
      console.log(`\n=== ${check.table}.${check.column} ===`);
      totalGroups += await reportFor(client, check);
    }
  } finally {
    await client.end();
  }

  console.log(
    totalGroups > 0
      ? `\n❌ ${totalGroups} groupe(s) de doublons au total — à arbitrer AVANT toute contrainte UNIQUE sur ces colonnes.`
      : '\n✅ Aucun doublon détecté sur les colonnes vérifiées.'
  );
  process.exit(totalGroups > 0 ? 1 : 0);
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
