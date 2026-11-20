'use client';

// Sélecteur de périmètre (plan-structures-agences.md S3) : le DG se place en
// vue d'une agence précise ou revient à « Toutes les agences ». Le périmètre
// est stocké en localStorage et porté en en-tête X-Structure par apiFetch —
// validé par le serveur à chaque requête (app_visible_structures).
import { useEffect, useState } from 'react';

import { fetchStructures, type ApiStructure } from '../../lib/structures';
import { useSession } from '../auth/AuthGate';

const SCOPE_KEY = 'asuka.scope.structure';

export function getScopeStructure(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(SCOPE_KEY);
}

export function setScopeStructure(id: string | null): void {
  if (id) window.localStorage.setItem(SCOPE_KEY, id);
  else window.localStorage.removeItem(SCOPE_KEY);
}

const DEMO_STRUCTURES: ApiStructure[] = [
  {
    id: 'demo-siege',
    parentId: null,
    type: 'siege',
    name: 'Siège — IMF Dakar',
    zone: 'Dakar',
    active: true,
  },
  {
    id: 'demo-dakar',
    parentId: 'demo-siege',
    type: 'agence',
    name: 'Agence Dakar — Médina',
    zone: 'Dakar',
    active: true,
  },
  {
    id: 'demo-pikine',
    parentId: 'demo-siege',
    type: 'agence',
    name: 'Agence Pikine',
    zone: 'Pikine',
    active: true,
  },
  {
    id: 'demo-thies',
    parentId: 'demo-siege',
    type: 'agence',
    name: 'Agence Thiès',
    zone: 'Thiès',
    active: true,
  },
];

export { DEMO_STRUCTURES };

/** `header` : visible dès md dans la barre du haut. `drawer` : visible sous md, dans le menu
 *  latéral — le header mobile n'a pas la place pour un champ de sélection. */
export function ScopeSelector({ variant = 'header' }: { variant?: 'header' | 'drawer' } = {}) {
  const { isDemo, permissions } = useSession();
  // `/api/v1/structures` est gardé par `parametrage.lire`. Le sélecteur est
  // rendu dans l'AppShell, donc sur TOUTES les pages : sans ce garde-fou, un
  // rôle qui n'a pas la permission (agent de terrain, chef d'agence, DG caisse…)
  // déclenchait un 403 sur chaque navigation. L'erreur était avalée, mais la
  // console était polluée et le test de parcours la comptabilisait en anomalie.
  // La permission vient de la session (`/api/v1/me`) — même source que le menu,
  // donc jamais de désynchronisation avec le serveur.
  const canReadStructures = permissions.some(
    p => p.module === 'parametrage' && p.action === 'lire'
  );
  const [structures, setStructures] = useState<ApiStructure[]>(isDemo ? DEMO_STRUCTURES : []);
  const [scopeId] = useState<string>(() => getScopeStructure() ?? 'all');

  useEffect(() => {
    // Sans permission : aucun appel. La liste reste vide et le sélecteur ne
    // rend rien (`structures.length < 2`) — pas de setState nécessaire ici.
    if (isDemo || !canReadStructures) return;
    fetchStructures()
      .then(list => setStructures(list))
      .catch(() => setStructures([]));
  }, [isDemo, canReadStructures]);

  // Le sélecteur n'a d'intérêt que si plusieurs structures sont visibles.
  // `structures.length < 2` couvre déjà le cas sans permission (liste vide) :
  // on ne fetch pas du tout, donc pas de 403 — pas de rendu.
  if (structures.length < 2) return null;

  const options = [
    { value: 'all', label: 'Toutes les agences' },
    ...structures.map(s => ({
      value: s.id,
      label: `${s.name} · ${s.type === 'siege' ? 'Siège' : 'Agence'}`,
    })),
  ];

  return (
    <label
      className={
        variant === 'drawer'
          ? 'flex items-center gap-2 md:hidden'
          : 'hidden items-center gap-2 md:flex'
      }
      title="Périmètre de consultation"
    >
      <span className="sr-only">Périmètre</span>
      <svg aria-hidden className="text-muted size-4" viewBox="0 0 20 20" fill="currentColor">
        <path d="M3 4.25A1.75 1.75 0 0 1 4.75 2.5h10.5A1.75 1.75 0 0 1 17 4.25v11.5A1.75 1.75 0 0 1 15.25 17.5H4.75A1.75 1.75 0 0 1 3 15.75V4.25Zm3.5 1.5a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 0-1.5h-3Zm6 0a.75.75 0 0 0 0 1.5h1a.75.75 0 0 0 0-1.5h-1Zm-6 4a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 0-1.5h-3Zm6 0a.75.75 0 0 0 0 1.5h1a.75.75 0 0 0 0-1.5h-1Zm-6 4a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 0-1.5h-3Zm6 0a.75.75 0 0 0 0 1.5h1a.75.75 0 0 0 0-1.5h-1Z" />
      </svg>
      <select
        aria-label="Périmètre de consultation"
        value={scopeId}
        onChange={e => {
          const v = e.target.value;
          setScopeStructure(v === 'all' ? null : v);
          window.location.reload();
        }}
        className="focus:border-accent focus:ring-accent/20 border-border bg-surface text-ink hover:border-faint h-9 w-full min-w-0 rounded-lg border px-2.5 text-sm transition-colors focus:ring-2 focus:outline-none md:w-44 xl:w-56"
      >
        {options.map(o => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
