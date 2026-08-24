'use client';

import { useMemo, useState, type ReactNode } from 'react';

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

const alignMap = { left: 'text-left', right: 'text-right tabular', center: 'text-center' } as const;

/** Tableau de données — colonnes financières alignées à droite (chiffres
 *  tabulaires), tri cliquable, états chargement/vide explicites. */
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

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse text-left">
        <thead>
          <tr className="bg-black/[0.025] text-[11px] tracking-widest text-slate-500 uppercase">
            {columns.map(col => (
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
                className={`first:rounded-tl-xl first:pl-4 last:rounded-tr-xl last:pr-4 px-3 py-2.5 font-semibold ${alignMap[col.align ?? 'left']}`}
              >
                {col.sortable ? (
                  <button
                    type="button"
                    onClick={() => toggleSort(col.key)}
                    className={`inline-flex items-center gap-1 rounded transition-colors hover:text-slate-800 ${
                      sortKey === col.key
                        ? 'text-primary-700 underline decoration-primary-300 underline-offset-4'
                        : ''
                    }`}
                  >
                    {col.header}
                    <svg
                      aria-hidden
                      className={`size-3 transition-transform duration-200 ease-out ${sortKey === col.key && sortDir === 'desc' ? 'rotate-180' : ''} ${
                        sortKey === col.key ? 'opacity-100' : 'opacity-30'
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
                  </button>
                ) : (
                  col.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-black/[0.05]">
          {loading
            ? Array.from({ length: 4 }).map((_, i) => (
                <tr key={`skeleton-${i}`}>
                  {columns.map(col => (
                    <td key={col.key} className="px-4 py-3">
                      <span className="block h-3 w-24 max-w-full animate-pulse rounded-full bg-slate-200/80" />
                    </td>
                  ))}
                </tr>
              ))
            : sorted.map(row => (
                <tr
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`transition-colors duration-150 ease-out hover:bg-primary-50/50 ${
                    onRowClick ? 'cursor-pointer' : ''
                  }`}
                >
                  {columns.map(col => (
                    <td
                      key={col.key}
                      className={`px-4 py-3 text-[13px] text-slate-700 first:pl-4 last:pr-4 ${alignMap[col.align ?? 'left']} ${col.className ?? ''}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
      {!loading && sorted.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
            <svg
              aria-hidden
              className="size-6"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fillRule="evenodd"
                d="M4 4a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H4Zm12 2.5V6H4v.5l6 4.5 6-4.5ZM4 8.2V14h12V8.2l-6 4.5-6-4.5Z"
                clipRule="evenodd"
              />
            </svg>
          </span>
          <p className="text-sm text-slate-500">{emptyMessage}</p>
          {emptyAction}
        </div>
      ) : null}
    </div>
  );
}
