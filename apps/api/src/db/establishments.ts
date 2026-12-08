// Résolution d'une IMF par son slug (PLAN-P3-connexions, phase 3 du plan ERP
// global). Lit le registre « asuka_control » (packages/database/control) —
// JAMAIS de donnée métier dedans, seulement le lien slug → base.
//
// Mode mono-IMF (ASUKA_CONTROL_URL absent) : ce module n'est jamais appelé —
// `isMultiImf()` vaut false et le reste du code garde le pool unique
// historique. C'est le seul garde-fou de compatibilité : AUCUNE autre
// condition ne doit dépendre de la présence d'IMF dans le registre.
import pg from 'pg';

export interface EstablishmentRow {
  slug: string;
  databaseName: string;
  status: 'essai' | 'actif' | 'suspendu' | 'ferme';
}

const CONTROL_URL = process.env.ASUKA_CONTROL_URL;
const BASE_URL = process.env.ASUKA_BASE_URL;

export function isMultiImf(): boolean {
  return Boolean(CONTROL_URL);
}

let controlPool: pg.Pool | null = null;

function getControlPool(): pg.Pool {
  if (!CONTROL_URL) {
    throw new Error('ASUKA_CONTROL_URL non configuré — mode mono-IMF, aucune résolution possible.');
  }
  controlPool ??= new pg.Pool({ connectionString: CONTROL_URL, max: 3 });
  return controlPool;
}

/** Même construction que packages/database/scripts/lib/targets.mjs
 *  (connectionStringFor) : même serveur, autre nom de base. */
export function connectionStringForDatabase(databaseName: string): string {
  if (!BASE_URL) {
    throw new Error('ASUKA_BASE_URL non configuré — mode mono-IMF, aucune résolution possible.');
  }
  const u = new URL(BASE_URL);
  u.pathname = '/' + databaseName;
  return u.toString();
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { row: EstablishmentRow | null; at: number }>();

/** Résout un slug ; `null` si inconnu. Résultat mis en cache 60 s (positif ET
 *  négatif) pour ne pas interroger le registre à chaque requête. */
export async function resolveEstablishment(slug: string): Promise<EstablishmentRow | null> {
  const cached = cache.get(slug);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.row;

  const r = await getControlPool().query<{
    slug: string;
    database_name: string;
    status: EstablishmentRow['status'];
  }>('SELECT slug, database_name, status FROM establishments WHERE slug = $1', [slug]);
  const row: EstablishmentRow | null = r.rows[0]
    ? { slug: r.rows[0].slug, databaseName: r.rows[0].database_name, status: r.rows[0].status }
    : null;
  cache.set(slug, { row, at: Date.now() });
  return row;
}

/** IMF actives — pour les jobs planifiés qui doivent boucler sur chacune. */
export async function listActiveEstablishments(): Promise<EstablishmentRow[]> {
  const r = await getControlPool().query<{ slug: string; database_name: string }>(
    "SELECT slug, database_name FROM establishments WHERE status = 'actif' ORDER BY slug"
  );
  return r.rows.map(x => ({
    slug: x.slug,
    databaseName: x.database_name,
    status: 'actif' as const,
  }));
}

/** Invalide le cache d'un slug (tests, ou après changement de statut). */
export function invalidateEstablishmentCache(slug?: string): void {
  if (slug) cache.delete(slug);
  else cache.clear();
}
