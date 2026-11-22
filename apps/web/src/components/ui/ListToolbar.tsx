'use client';

import type { ReactNode } from 'react';

export interface ListFilter {
  value: string;
  label: string;
  /** Nombre affiché à côté du libellé ; omis si inconnu. */
  count?: number;
}

export interface ListToolbarProps {
  /** Recherche en texte libre. Absente : pas de champ. */
  search?: { value: string; onChange: (v: string) => void; placeholder: string };
  /** Filtres mutuellement exclusifs (un seul actif à la fois). */
  filters?: ListFilter[];
  active?: string;
  onFilter?: (value: string) => void;
  /** Actions à droite (exporter, créer…). */
  actions?: ReactNode;
}

/** Barre au-dessus d'une liste : recherche, filtres à bascule, actions. Les filtres
 *  portent leur effectif pour que l'utilisateur voie le volume avant de cliquer. */
export function ListToolbar({ search, filters, active, onFilter, actions }: ListToolbarProps) {
  return (
    <div className="border-hairline flex flex-wrap items-center gap-3 border-b px-4 py-3 sm:px-5">
      {search ? (
        <label className="relative w-full sm:w-72">
          <span className="sr-only">{search.placeholder}</span>
          <svg
            aria-hidden
            className="text-faint pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            viewBox="0 0 20 20"
            fill="currentColor"
          >
            <path
              fillRule="evenodd"
              d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.45 4.39l3.08 3.08a.75.75 0 1 1-1.06 1.06l-3.08-3.08A7 7 0 0 1 2 9Z"
              clipRule="evenodd"
            />
          </svg>
          <input
            type="search"
            value={search.value}
            onChange={e => search.onChange(e.target.value)}
            placeholder={search.placeholder}
            className="border-border bg-surface text-ink placeholder:text-faint focus:border-accent focus:ring-accent/20 h-9 w-full rounded-lg border pr-3 pl-9 text-sm focus:ring-2 focus:outline-none"
          />
        </label>
      ) : null}

      {filters && filters.length > 0 ? (
        <div role="tablist" aria-label="Filtrer la liste" className="flex flex-wrap gap-1">
          {filters.map(f => {
            const on = f.value === active;
            return (
              <button
                key={f.value}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => onFilter?.(f.value)}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm transition-colors ${
                  on
                    ? 'bg-accent-soft text-accent-hover font-semibold'
                    : 'text-muted hover:bg-subtle hover:text-ink'
                }`}
              >
                {f.label}
                {f.count !== undefined ? (
                  <span className={`tabular text-xs ${on ? '' : 'text-faint'}`}>{f.count}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {actions ? <div className="ml-auto flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export interface ListSummaryItem {
  value: number | string;
  label: string;
  /** Met la valeur en couleur d'alerte : à réserver aux éléments à traiter. */
  alert?: boolean;
}

/** Phrase de synthèse au-dessus d'une liste : une ligne, des chiffres en gras,
 *  remplace les cartes de KPI. Lisible d'un coup d'œil, sans décor. */
export function ListSummary({ items }: { items: ListSummaryItem[] }) {
  return (
    <p className="text-muted flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
      {items.map(item => (
        <span key={item.label} className="whitespace-nowrap">
          <span
            className={`font-display tabular mr-1.5 text-base font-semibold ${
              item.alert ? 'text-danger' : 'text-ink'
            }`}
          >
            {item.value}
          </span>
          {item.label}
        </span>
      ))}
    </p>
  );
}
