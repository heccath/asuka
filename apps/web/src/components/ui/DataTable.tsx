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
  /** Recherche intégrée, active par défaut (texte des champs de la ligne). `false` la masque
   *  quand la page fournit déjà sa propre barre ; `getText` précise les champs cherchés. */
  search?: false | { placeholder?: string; getText?: (row: T) => string };
  /** Taille de page initiale (10, 25 ou 50). Par défaut 25. */
  pageSize?: number;
}

const PAGE_SIZES = [10, 25, 50] as const;

function pageWindow(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | '…')[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('…');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push('…');
  pages.push(total);
  return pages;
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
  search,
  pageSize: initialPageSize = 25,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [query, setQuery] = useState('');
  const [size, setSize] = useState<number>(
    (PAGE_SIZES as readonly number[]).includes(initialPageSize) ? initialPageSize : 25
  );
  const [page, setPage] = useState(1);

  const searchOn = search !== false;
  const placeholder = (search && search.placeholder) || 'Rechercher dans la liste…';
  const textOf = (row: T): string =>
    search && search.getText
      ? search.getText(row)
      : Object.values(row as Record<string, unknown>)
          .filter(v => typeof v === 'string' || typeof v === 'number')
          .join(' ');

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('fr');
    if (!searchOn || !q) return data;
    return data.filter(row => textOf(row).toLocaleLowerCase('fr').includes(q));
    // `textOf` dépend de `search` (prop d'objet recréée à chaque rendu) : on suit `query` et `data`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, query, searchOn]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find(c => c.key === sortKey);
    if (!col) return filtered;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = a[sortKey as keyof T];
      const bv = b[sortKey as keyof T];
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv), 'fr') * dir;
    });
  }, [filtered, sortKey, sortDir, columns]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / size));
  const currentPage = Math.min(page, pageCount);
  const pageRows = useMemo(
    () => sorted.slice((currentPage - 1) * size, currentPage * size),
    [sorted, currentPage, size]
  );
  const from = sorted.length === 0 ? 0 : (currentPage - 1) * size + 1;
  const to = Math.min(currentPage * size, sorted.length);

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
      {searchOn && data.length > 0 ? (
        <div className="border-hairline border-b px-4 py-3 sm:px-5">
          <label className="relative block w-full sm:w-72">
            <span className="sr-only">{placeholder}</span>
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
              value={query}
              onChange={e => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder={placeholder}
              className="border-border bg-surface text-ink placeholder:text-faint focus:border-accent focus:ring-accent/20 h-9 w-full rounded-lg border pr-3 pl-9 text-sm focus:ring-2 focus:outline-none"
            />
          </label>
        </div>
      ) : null}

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
                : pageRows.map(row => (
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
            : pageRows.map(row => {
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
          <p className="text-ink text-sm font-medium">
            {query && data.length > 0 ? 'Aucun résultat pour cette recherche.' : emptyMessage}
          </p>
          {emptyAction ? <div className="mt-4 flex justify-center">{emptyAction}</div> : null}
        </div>
      ) : null}

      {!loading && sorted.length > 0 ? (
        <nav
          aria-label="Pagination"
          className="border-hairline flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm sm:px-5"
        >
          <p className="text-muted tabular">
            {from}–{to} sur {sorted.length}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-muted flex items-center gap-2 text-xs">
              Lignes
              <select
                value={size}
                onChange={e => {
                  setSize(Number(e.target.value));
                  setPage(1);
                }}
                className="border-border bg-surface text-ink h-8 rounded-md border px-2 text-xs"
              >
                {PAGE_SIZES.map(n => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage(currentPage - 1)}
                disabled={currentPage <= 1}
                className="text-muted hover:bg-subtle hover:text-ink h-8 rounded-md px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
              >
                Précédent
              </button>
              {pageWindow(currentPage, pageCount).map((p, i) =>
                p === '…' ? (
                  <span key={`gap-${i}`} className="text-faint px-1 text-xs">
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPage(p)}
                    aria-current={p === currentPage ? 'page' : undefined}
                    className={`tabular h-8 min-w-8 rounded-md px-2.5 text-xs ${
                      p === currentPage
                        ? 'bg-accent-soft text-accent-hover font-semibold'
                        : 'text-muted hover:bg-subtle hover:text-ink'
                    }`}
                  >
                    {p}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => setPage(currentPage + 1)}
                disabled={currentPage >= pageCount}
                className="text-muted hover:bg-subtle hover:text-ink h-8 rounded-md px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
              >
                Suivant
              </button>
            </div>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
