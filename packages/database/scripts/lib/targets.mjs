// Registre « asuka_control » (PLAN-P1-registre) : résolution des cibles d'un
// runner multi-bases et verrou par IMF pendant une migration.
import pg from 'pg';

/** Connexion de base → même serveur, autre nom de base (hébergement partagé
 *  par défaut pour 3 à 5 IMF — decisions-phase1.md §4). */
export function connectionStringFor(baseUrl, databaseName) {
  const u = new URL(baseUrl);
  u.pathname = '/' + databaseName;
  return u.toString();
}

async function withControlClient(controlUrl, fn) {
  const client = new pg.Client({ connectionString: controlUrl });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** @returns {Promise<Array<{slug, database_name, display_name, status, schema_version}>>} */
export async function listEstablishments(controlUrl, { status } = {}) {
  return withControlClient(controlUrl, async client => {
    const rows = status
      ? await client.query(
          'SELECT slug, database_name, display_name, status, schema_version FROM establishments WHERE status = $1 ORDER BY slug',
          [status]
        )
      : await client.query(
          'SELECT slug, database_name, display_name, status, schema_version FROM establishments ORDER BY slug'
        );
    return rows.rows;
  });
}

export async function getEstablishment(controlUrl, slug) {
  return withControlClient(controlUrl, async client => {
    const row = await client.query('SELECT * FROM establishments WHERE slug = $1', [slug]);
    return row.rows[0] ?? null;
  });
}

export async function createEstablishment(controlUrl, { slug, databaseName, displayName }) {
  return withControlClient(controlUrl, async client => {
    const row = await client.query(
      `INSERT INTO establishments (slug, database_name, display_name, status)
       VALUES ($1, $2, $3, 'essai') RETURNING *`,
      [slug, databaseName, displayName]
    );
    return row.rows[0];
  });
}

export async function setEstablishmentStatus(controlUrl, slug, status) {
  return withControlClient(controlUrl, client =>
    client.query('UPDATE establishments SET status = $1 WHERE slug = $2', [status, slug])
  );
}

export async function recordMigrationRun(controlUrl, { slug, migration, result, error }) {
  return withControlClient(controlUrl, client =>
    client.query(
      `INSERT INTO migration_runs (slug, migration, result, error, finished_at)
       VALUES ($1, $2, $3, $4, now())`,
      [slug, migration, result, error ?? null]
    )
  );
}

export async function updateSchemaVersion(controlUrl, slug, version) {
  return withControlClient(controlUrl, client =>
    client.query('UPDATE establishments SET schema_version = $1 WHERE slug = $2', [version, slug])
  );
}

/** Hash 32 bits déterministe (seul le déterminisme compte, pas l'algorithme). */
function lockKeyFor(slug) {
  const s = `asuka-migrate:${slug}`;
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

/**
 * Exécute `fn` sous un verrou consultatif PostgreSQL propre à `slug`, pris sur
 * la base de l'IMF elle-même (une migration à la fois par base, même en cas de
 * deux runners lancés en parallèle). Si le verrou est déjà pris, `fn` n'est
 * PAS appelé et `{ locked: false }` est renvoyé — l'appelant doit alors
 * signaler la base comme ignorée, pas comme échouée.
 */
export async function withEstablishmentLock(connectionString, slug, fn) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const key = lockKeyFor(slug);
    const got = await client.query('SELECT pg_try_advisory_lock($1) AS ok', [key]);
    if (!got.rows[0].ok) return { locked: false };
    try {
      const result = await fn();
      return { locked: true, result };
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [key]);
    }
  } finally {
    await client.end();
  }
}
