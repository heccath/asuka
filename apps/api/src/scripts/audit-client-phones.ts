/**
 * Audit `clients.phone` avant pose de la contrainte d'unicité (décision RG D2).
 *
 * ⚠️ L'unicité du téléphone client n'est PAS assurée en base : le
 * `UNIQUE (tenant_id, phone)` de la migration 0001 (l. 232) a disparu avec
 * la colonne `tenant_id`, supprimée en `DROP COLUMN ... CASCADE` par la
 * migration 0052 (opérateur unique). `app_client_find_by_phone` fait pourtant
 * `WHERE c.phone = p_phone ... LIMIT 1` (migration 0058, l. 63-74) : deux
 * clients au même numéro font recevoir à l'un le code de l'autre, puis voir
 * le portefeuille de l'autre (encours, échéances, épargne).
 *
 * Ce script est le prérequis du backfill : il ne modifie RIEN, il rapporte.
 * Lancer sur une base de production AVANT d'appliquer la contrainte.
 *
 *   yarn workspace @repo/api tsx-check  → non : le projet interdit tsx.
 *   Build puis exécution :
 *     yarn workspace @repo/api build
 *     node --experimental-strip-types apps/api/dist/scripts/audit-client-phones.js
 *   ou plus simple, en SQL direct (voir apps/api/src/scripts/AUDIT-CLIENT-PHONES.sql)
 *
 * Sortie : rapport detailing les doublons exacts, les formats heterogenes et
 * les collisions APRES normalisation E.164 — les trois causes d'un echec de
 * l'index unique.
 */
import pg from 'pg';

import { requireExplicitDatabase } from '../../../../scripts/assert-test-database.mjs';

// Pas de repli vers le 5432 : la cible doit être explicite (garde partagée).
const URL = requireExplicitDatabase({
  env: process.env,
  url: process.env.DATABASE_URL,
  name: 'DATABASE_URL',
});

export async function auditClientPhones(): Promise<void> {
  const c = new pg.Client({ connectionString: URL, options: '-c timezone=UTC' });
  await c.connect();

  const say = (s: string) => process.stdout.write(`${s}\n`);

  const cons = await c.query<{ conname: string; def: string }>(
    `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'clients'::regclass AND contype IN ('u','p')`
  );
  say('=== 1. CONTRAINTES SUR clients ===');
  for (const r of cons.rows) say(`  ${r.conname} : ${r.def}`);

  const vol = await c.query<{ vivants: number; avec_tel: number; sans_tel: number }>(
    `SELECT count(*) FILTER (WHERE deleted_at IS NULL)::int AS vivants,
            count(*) FILTER (WHERE deleted_at IS NULL AND phone IS NOT NULL)::int AS avec_tel,
            count(*) FILTER (WHERE deleted_at IS NULL AND (phone IS NULL OR btrim(phone) = ''))::int AS sans_tel
       FROM clients`
  );
  const v = vol.rows[0];
  say(`\n=== 2. VOLUMETRIE ===`);
  say(
    `  clients vivants ${v.vivants} | avec telephone ${v.avec_tel} | sans telephone ${v.sans_tel}`
  );

  const dup = await c.query<{ phone: string; n: number; ids: string[] }>(
    `SELECT phone, count(*)::int AS n, array_agg(id::text) AS ids
       FROM clients
      WHERE deleted_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> ''
      GROUP BY phone HAVING count(*) > 1 ORDER BY n DESC, phone`
  );
  say(`\n=== 3. DOUBLONS EXACTS (bloquants pour un UNIQUE) ===`);
  if (dup.rows.length === 0) say('  aucun.');
  for (const r of dup.rows) say(`  ${r.phone} x${r.n} -> ${r.ids.join(', ')}`);

  const fmt = await c.query<{
    avec_plus: number;
    que_chiffres: number;
    avec_spaces: number;
    avec_ponctuation: number;
    trop_court: number;
  }>(
    `SELECT count(*) FILTER (WHERE phone LIKE '+%')::int AS avec_plus,
            count(*) FILTER (WHERE phone ~ '^[0-9]+$')::int AS que_chiffres,
            count(*) FILTER (WHERE phone ~ '[[:space:]]')::int AS avec_spaces,
            count(*) FILTER (WHERE phone ~ '[-()./]')::int AS avec_ponctuation,
            count(*) FILTER (WHERE length(phone) < 8)::int AS trop_court
       FROM clients WHERE deleted_at IS NULL AND phone IS NOT NULL`
  );
  const f = fmt.rows[0];
  say(`\n=== 4. FORMATS HETEROGENES ===`);
  say(`  debut '+' : ${f.avec_plus} | que des chiffres : ${f.que_chiffres}`);
  say(
    `  espaces : ${f.avec_spaces} | ponctuation : ${f.avec_ponctuation} | longueur < 8 : ${f.trop_court}`
  );

  // Normalisation E.164 « best effort », SANS déduire l'indicatif pays :
  // on retire les séparateurs puis on compare l'indicatif + les 8 premiers
  // chiffres, ce qui rapproche deux écritures divergentes d'un même numéro
  // national. Volontairement conservateur — voir §5-bis pour ce qui échappe
  // à cette comparaison et demande un arbitrage humain.
  const coll = await c.query<{ norm: string; n: number; phones: string[] }>(
    `WITH digits AS (
       SELECT id, phone,
              regexp_replace(phone, '[^0-9]', '', 'g') AS d
         FROM clients
        WHERE deleted_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> ''
     ), grouped AS (
       SELECT substr(d, 1, 3) AS prefix3,
              count(*)::int AS n,
              array_agg(phone) AS phones
         FROM digits
        WHERE length(d) >= 8
        GROUP BY 1
       HAVING count(*) > 1
     ) SELECT (CASE WHEN phones[1] LIKE '+%' THEN '+' ELSE '' END) || prefix3 AS norm,
              n, phones
       FROM grouped ORDER BY n DESC, prefix3 LIMIT 50`
  );
  say(`\n=== 5. COLLISIONS INDICATIF + 8 CHIFFRES (le vrai bloqueur) ===`);
  if (coll.rows.length === 0) say('  aucune.');
  for (const r of coll.rows) say(`  ${r.norm} x${r.n} : ${JSON.stringify(r.phones)}`);

  // §5-bis : même fin de numéro national, écrit avec ou sans indicatif.
  const pfx = await c.query<{ national: string; n: number; phones: string[] }>(
    `WITH digits AS (
       SELECT phone, regexp_replace(phone, '[^0-9]', '', 'g') AS d
         FROM clients
        WHERE deleted_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> ''
     ), suffix AS (
       SELECT right(d, 9) AS national, phone FROM digits WHERE length(d) >= 9
     )
     SELECT national, count(*)::int AS n, array_agg(phone) AS phones
       FROM suffix GROUP BY 1 HAVING count(*) > 1
      ORDER BY n DESC LIMIT 50`
  );
  say(`\n=== 5-bis. MEME NUMERO NATIONAL AVEC/SANS INDICATIF (controle manuel) ===`);
  if (pfx.rows.length === 0) say('  aucune.');
  for (const r of pfx.rows) say(`  ...${r.national} x${r.n} : ${JSON.stringify(r.phones)}`);

  // §6 : informatif. La table `users` peut être absente sur une base en cours
  // d'initialisation ou sur une sonde réduite : on n'interrompt pas l'audit.
  say(`\n=== 6. CLIENTS SANS COMPTE users (information) ===`);
  let orphans = -1;
  try {
    const res = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM clients cl
        WHERE cl.deleted_at IS NULL AND cl.phone IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM users u WHERE u.phone = cl.phone)`
    );
    orphans = res.rows[0]?.n ?? 0;
    say(`  ${orphans} client(s) sans utilisateur rattache par telephone`);
  } catch {
    say('  indisponible (table `users` absente) — section ignoree.');
  }

  say(`\n=== VERDICT ===`);
  // `pg` type `rowCount` comme `number | null` : on fige la lecture.
  // §5 et §5-bis se recoupent volontairement (un même groupe peut apparaître
  // dans les deux) : on ne somme pas, on décide sur la présence de lignes.
  const bloquants = dup.rows.length + coll.rows.length + pfx.rows.length;
  say(
    bloquants === 0
      ? '  AUCUN DOUBLON : la contrainte UNIQUE peut etre appliquee. Prevoir la migration du backfill de normalisation.'
      : `  ${bloquants} groupe(s) bloquant(s) : traiter (delegation/mandataire ou fusion) AVANT de poser l'UNIQUE.`
  );
  say(
    `  ${orphans > 0 ? `${orphans} client(s) sans compte users — prevoir le rattachement avant ouverture du portail.` : 'Rattachement users : rien a signaler.'}`
  );

  await c.end();
}

if (process.argv[1]?.endsWith('audit-client-phones.js')) {
  await auditClientPhones();
}
