'use client';

import { useMemo, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';

/** Vrai sous 640 px : une seule mise en page est rendue (pas de doublon dans le DOM). */
const COMPACT_QUERY = '(max-width: 639px)';
function subscribeCompact(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const mql = window.matchMedia(COMPACT_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}
function useCompact(): boolean {
  return useSyncExternalStore(
    subscribeCompact,
    () =>
      typeof window !== 'undefined' &&
      !!window.matchMedia &&
      window.matchMedia(COMPACT_QUERY).matches,
    () => false
  );
}

export interface Column<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  className?: string;
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyMessage?: string;
  emptyAction?: ReactNode;
  onRowClick?: (row: T) => void;
}

const alignClass = {
  left: 'text-left',
  right: 'text-right tabular',
  center: 'text-center',
} as const;

const SKELETON_WIDTHS = ['w-32', 'w-20', 'w-24', 'w-16', 'w-28'];

/** Registre de données : une feuille lisible, en-tête discret, lignes denses, chiffres
 *  alignés à droite. Sur mobile, chaque ligne devient une fiche (libellé / valeur).
 *  Le tri n'est proposé que sur les colonnes déclarées `sortable`. */
export function DataTable<T>({
  columns,
  data,
  rowKey,
  loading = false,
  emptyMessage = 'Aucune donnée à afficher.',
  emptyAction,
  onRowClick,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const sorted = useMemo(() => {
    if (!sortKey) return data;
    const col = columns.find(c => c.key === sortKey);
    if (!col) return data;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...data].sort((a, b) => {
      const av = a[sortKey as keyof T];
      const bv = b[sortKey as keyof T];
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv), 'fr') * dir;
    });
  }, [data, sortKey, sortDir, columns]);

  function toggleSort(key: string): void {
    if (sortKey === key) {
      setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  const compact = useCompact();
  const empty = !loading && sorted.length === 0;

  return (
    <div>
      {/* Tableau — à partir de sm */}
      {!compact ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-max border-collapse text-left">
            <thead>
              <tr className="border-border border-b">
                {columns.map((col, i) => (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={
                      sortKey === col.key
                        ? sortDir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : undefined
                    }
                    className={`text-muted h-10 px-4 text-[13px] font-medium whitespace-nowrap ${
                      i === 0 ? 'pl-5' : ''
                    } ${i === columns.length - 1 ? 'pr-5' : ''} ${alignClass[col.align ?? 'left']}`}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={`hover:text-ink inline-flex items-center gap-1.5 rounded transition-colors ${
                          sortKey === col.key ? 'text-ink' : ''
                        }`}
                      >
                        {col.header}
                        {sortKey === col.key ? (
                          <svg
                            aria-hidden
                            className={`text-accent-hover size-3.5 transition-transform duration-200 ease-out ${
                              sortDir === 'desc' ? 'rotate-180' : ''
                            }`}
                            viewBox="0 0 20 20"
                            fill="currentColor"
                          >
                            <path
                              fillRule="evenodd"
                              d="M10 17a.75.75 0 0 1-.75-.75V5.61L5.3 9.57a.75.75 0 0 1-1.06-1.06l5.25-5.25a.75.75 0 0 1 1.06 0l5.25 5.25a.75.75 0 1 1-1.06 1.06l-3.95-3.96v10.64A.75.75 0 0 1 10 17Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        ) : null}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading
                ? Array.from({ length: 5 }).map((_, r) => (
                    <tr key={`sk-${r}`} className="border-hairline border-b">
                      {columns.map((col, c) => (
                        <td key={col.key} className={`h-12 px-4 ${c === 0 ? 'pl-5' : ''}`}>
                          <span
                            aria-hidden
                            className={`bg-subtle block h-3 animate-pulse rounded-full ${
                              SKELETON_WIDTHS[(r + c) % SKELETON_WIDTHS.length]
                            } ${alignClass[col.align ?? 'left'].includes('right') ? 'ml-auto' : ''}`}
                          />
                        </td>
                      ))}
                    </tr>
                  ))
                : sorted.map(row => (
                    <tr
                      key={rowKey(row)}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      className={`border-hairline hover:bg-subtle/60 border-b transition-colors duration-150 last:border-b-0 ${
                        onRowClick ? 'cursor-pointer' : ''
                      }`}
                    >
                      {columns.map((col, i) => (
                        <td
                          key={col.key}
                          className={`text-ink h-12 px-4 text-sm ${i === 0 ? 'pl-5 font-medium' : ''} ${
                            i === columns.length - 1 ? 'pr-5' : ''
                          } ${alignClass[col.align ?? 'left']} ${col.className ?? ''}`}
                        >
                          {col.render(row)}
                        </td>
                      ))}
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Fiches — sous sm : une ligne = une carte lisible au pouce */}
      {compact ? (
        <ul className="divide-hairline divide-y">
          {loading
            ? Array.from({ length: 4 }).map((_, r) => (
                <li key={`skm-${r}`} className="space-y-2 px-4 py-4">
                  <span
                    aria-hidden
                    className="bg-subtle block h-3.5 w-40 animate-pulse rounded-full"
                  />
                  <span
                    aria-hidden
                    className="bg-subtle block h-3 w-28 animate-pulse rounded-full"
                  />
                </li>
              ))
            : sorted.map(row => {
                const [head, ...rest] = columns;
                const open = onRowClick ? () => onRowClick(row) : undefined;
                const onKey = open
                  ? (e: KeyboardEvent<HTMLLIElement>) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        open();
                      }
                    }
                  : undefined;
                return (
                  <li
                    key={rowKey(row)}
                    onClick={open}
                    onKeyDown={onKey}
                    tabIndex={open ? 0 : undefined}
                    className={`px-4 py-3.5 ${open ? 'active:bg-subtle cursor-pointer' : ''}`}
                  >
                    <div className="text-ink text-sm font-medium">{head.render(row)}</div>
                    {rest.length > 0 ? (
                      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                        {rest.map(col => (
                          <div key={col.key} className="min-w-0">
                            <dt className="text-muted text-xs">{col.header}</dt>
                            <dd className="text-ink tabular truncate">{col.render(row)}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </li>
                );
              })}
        </ul>
      ) : null}

      {empty ? (
        <div className="px-5 py-12 text-center sm:py-16">
          <p className="text-ink text-sm font-medium">{emptyMessage}</p>
          {emptyAction ? <div className="mt-4 flex justify-center">{emptyAction}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
