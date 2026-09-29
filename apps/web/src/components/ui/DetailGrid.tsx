// Briques des modales de détail (actions « Voir » des listes) :
//   - DetailGrid : grille clé/valeur utilisée dans les modales ;
//   - ViewAction : bouton d'action de ligne (icône œil) ouvrant la modale.
'use client';

import type { ReactNode } from 'react';

export function DetailGrid({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 rounded-2xl bg-slate-900 p-4 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{k}</dt>
          <dd className="mt-1 truncate text-sm font-medium text-slate-200">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ViewAction({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="hover:bg-primary-500/10 hover:text-primary-300 grid size-8 place-items-center rounded-xl text-slate-400 transition-colors"
    >
      <svg aria-hidden className="size-4.5" viewBox="0 0 20 20" fill="currentColor">
        <path d="M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
        <path
          fillRule="evenodd"
          d="M.664 10.59a1.65 1.65 0 0 1 0-1.18C2.425 5.08 5.96 3 10 3c4.04 0 7.575 2.08 9.336 6.41.144.363.144.777 0 1.18C17.575 14.92 14.04 17 10 17c-4.04 0-7.575-2.08-9.336-6.41Zm8.885 4.16a5.75 5.75 0 0 1-5.4-4.75 4.5 4.5 0 0 1 5.4-6.36 4.5 4.5 0 0 1 0 9.36 5.74 5.74 0 0 0 0 1.75Z"
          clipRule="evenodd"
        />
      </svg>
    </button>
  );
}

/** Bouton d'action de ligne (icône générique : crayon, version, etc.). */
export function IconAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="hover:bg-primary-500/10 hover:text-primary-300 grid size-8 place-items-center rounded-xl text-slate-400 transition-colors"
    >
      {children}
    </button>
  );
}

const rowActionTones = {
  neutral:
    'border-white/10 bg-slate-900 text-slate-300 hover:border-primary-500/40 hover:bg-primary-500/10 hover:text-primary-300',
  danger: 'border-danger/25 bg-slate-900 text-danger hover:bg-danger-bg',
} as const;

/** Action de liste explicite — icône + libellé (jamais l'icône seule). */
export function RowAction({
  label,
  onClick,
  tone = 'neutral',
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  tone?: 'neutral' | 'danger';
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-sm transition-colors duration-150 ease-out active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${rowActionTones[tone]}`}
    >
      {children}
      {label}
    </button>
  );
}
