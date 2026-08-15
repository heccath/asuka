// Briques des modales de détail (actions « Voir » des listes) :
//   - DetailGrid : grille clé/valeur utilisée dans les modales ;
//   - ViewAction : bouton d'action de ligne (icône œil) ouvrant la modale.
'use client';

import type { ReactNode } from 'react';

export function DetailGrid({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="border-b border-slate-100 pb-2">
          <dt className="text-xs font-medium text-slate-400 uppercase">{k}</dt>
          <dd className="mt-0.5 text-sm font-medium text-slate-800">{v}</dd>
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
      className="text-slate-400 grid size-8 place-items-center rounded-xl transition-colors hover:bg-primary-50 hover:text-primary-600"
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
      className="text-slate-400 grid size-8 place-items-center rounded-xl transition-colors hover:bg-primary-50 hover:text-primary-600"
    >
      {children}
    </button>
  );
}
