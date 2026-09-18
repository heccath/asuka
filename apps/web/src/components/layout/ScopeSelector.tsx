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

export function ScopeSelector() {
  const { isDemo } = useSession();
  const [structures, setStructures] = useState<ApiStructure[]>(isDemo ? DEMO_STRUCTURES : []);
  const [scopeId] = useState<string>(() => getScopeStructure() ?? 'all');

  useEffect(() => {
    if (!isDemo) {
      fetchStructures()
        .then(list => setStructures(list))
        .catch(() => setStructures([]));
    }
  }, [isDemo]);

  // Le sélecteur n'a d'intérêt que si plusieurs structures sont visibles
  if (structures.length < 2) return null;

  const options = [
    { value: 'all', label: 'Toutes les agences' },
    ...structures.map(s => ({
      value: s.id,
      label: `${s.name} · ${s.type === 'siege' ? 'Siège' : 'Agence'}`,
    })),
  ];

  return (
    <label className="hidden items-center gap-2 md:flex" title="Périmètre de consultation">
      <span className="sr-only">Périmètre</span>
      <svg aria-hidden className="size-4 text-slate-400" viewBox="0 0 20 20" fill="currentColor">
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
        className="focus:border-primary-500 focus:ring-primary-500/20 h-9 max-w-56 rounded-xl border border-white/10 bg-slate-950 px-2.5 text-sm text-slate-300 transition-colors hover:border-white/20 focus:ring-2 focus:outline-none"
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
