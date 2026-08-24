'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import type { MenuGroup } from '../../lib/menu';

export interface SidebarProps {
  groups: MenuGroup[];
  tenantLabel?: string;
  onNavigate?: () => void;
}

/** Icônes par module — Heroicons outline (viewBox 20). */
const MODULE_ICONS: Record<string, ReactNode> = {
  tableau_de_bord: (
    <path
      fillRule="evenodd"
      d="M3 4.5A1.5 1.5 0 0 1 4.5 3h3A1.5 1.5 0 0 1 9 4.5v3A1.5 1.5 0 0 1 7.5 9h-3A1.5 1.5 0 0 1 3 7.5v-3Zm8 0A1.5 1.5 0 0 1 12.5 3h3A1.5 1.5 0 0 1 17 4.5v3a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 11 7.5v-3ZM3 12.5A1.5 1.5 0 0 1 4.5 11h3a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 7.5 17h-3A1.5 1.5 0 0 1 3 15.5v-3Zm8 0a1.5 1.5 0 0 1 1.5-1.5h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3Z"
      clipRule="evenodd"
    />
  ),
  prospects: (
    <path
      fillRule="evenodd"
      d="M10 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm-6 8a3 3 0 0 1 3-3h2a3 3 0 0 1 3 3v1a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-1Zm11-7.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Zm-2.5 4h.5a3 3 0 0 1 3 3V14a1 1 0 0 1-1 1h-2v-1.5a3.5 3.5 0 0 0-.5-1.87V10.5a2 2 0 0 0 0-.06Z"
      clipRule="evenodd"
    />
  ),
  clients: (
    <path
      d="M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.5-1a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM2.25 15.25A4.25 4.25 0 0 1 6.5 11h1a4.25 4.25 0 0 1 4.25 4.25v.5c0 .69-.56 1.25-1.25 1.25H3.5c-.69 0-1.25-.56-1.25-1.25v-.5Zm12.75-3h.75A3.25 3.25 0 0 1 19 15.5V17a1 1 0 0 1-1 1h-3v-.75c0-1.28-.47-2.45-1.25-3.36.22-.4.41-.83.56-1.27a4.4 4.4 0 0 1 .69-.37Z"
    />
  ),
  demandes: (
    <path
      fillRule="evenodd"
      d="M4.5 2.5A1.5 1.5 0 0 1 6 1h8a1.5 1.5 0 0 1 1.5 1.5v15a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5v-15ZM8 4.5a.75.75 0 0 0 0 1.5h4a.75.75 0 0 0 0-1.5H8Zm-.75 4.25A.75.75 0 0 1 8 8h4a.75.75 0 0 1 0 1.5H8a.75.75 0 0 1-.75-.75ZM8 12a.75.75 0 0 0 0 1.5h2.5a.75.75 0 0 0 0-1.5H8Z"
      clipRule="evenodd"
    />
  ),
  credits: (
    <path
      d="M1.5 5.5A1.5 1.5 0 0 1 3 4h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 17 16H3a1.5 1.5 0 0 1-1.5-1.5v-9Zm2.5 2.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Zm0 4.5a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75ZM12 8.5a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5Zm3.75 1a.75.75 0 0 0 0 1.5h1a.75.75 0 0 0 0-1.5h-1Z"
    />
  ),
  groupes: (
    <path
      d="M6.5 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM2.5 13.5a4 4 0 0 1 4-4h0a4 4 0 0 1 4 4c0 .83-.67 1.5-1.5 1.5H4c-.83 0-1.5-.67-1.5-1.5ZM13.5 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM11.44 10.04a4.98 4.98 0 0 1 2.84 1.36c.9.87 1.46 2.05 1.5 3.35.02.44-.34.75-.78.75H15.5a1 1 0 0 1-1-1v-.17a3.6 3.6 0 0 0-.76-2.24 3.06 3.06 0 0 0-.56-.55 1.5 1.5 0 0 0-2.74-.5Z"
    />
  ),
  tontines: (
    <path
      d="M6.5 3a2 2 0 0 1 2 2v2.13A7.5 7.5 0 0 1 9.25 7h1.5a7.48 7.48 0 0 1 .75.13V5a2 2 0 0 1 2-2h1A1.5 1.5 0 0 1 16.5 4.5v4.56a6.5 6.5 0 0 1 0 8.66A1.5 1.5 0 0 1 15 19.5h-1a2 2 0 0 1-2-2v-2.13a7.5 7.5 0 0 1-.75-.13h-1.5c-.25 0-.5.04-.75.13v2.13a2 2 0 0 1-2 2H6a1.5 1.5 0 0 1-1.5-1.5v-4.56a6.5 6.5 0 0 1 0-8.66V4.5A1.5 1.5 0 0 1 6 3h.5Z"
    />
  ),
  epargne: (
    <path d="M2 4.75A1.75 1.75 0 0 1 3.75 3h7.5A1.75 1.75 0 0 1 13 4.75v.42c1.41.56 2.55 1.52 3.34 2.75h.66A1.5 1.5 0 0 1 18.5 9.5v1a1.5 1.5 0 0 1-1.5 1.5h-.05a7.5 7.5 0 0 1-.55 1.32l.8 1.6a1 1 0 0 1-.9 1.46H15.6a1 1 0 0 1-.94-.66l-.55-1.38A8 8 0 0 1 6 14.05v.2a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1v-6.9A1.75 1.75 0 0 1 2 5.58v-.83ZM5.5 8.25a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" />
  ),
  caisse: (
    <path
      d="M6.5 3A2.5 2.5 0 0 0 4 5.5v.5h9.5a3.5 3.5 0 0 0-2.4-.5c.1-.28.27-.53.5-.72l.12-.12.33-.33a.7.7 0 0 1 .5-.2h2.62c.84 0 1.37.8 1.2 1.61l-2.1 7.9a1.5 1.5 0 0 1-1.44 1.15H6.04a3 3 0 0 1-2.9-2.2L2.62 9.1A1.75 1.75 0 0 1 4.2 6.8h.8v-1.3A1.5 1.5 0 0 1 6.5 4.5h7.2a1.5 1.5 0 0 1 0 3H4a.5.5 0 0 0-.5.5v.25a.5.5 0 0 0 .5.5h9.7a.5.5 0 0 1 .48.61l-1.36 5.1a.5.5 0 0 1-.48.38H6.04a1.5 1.5 0 0 1-1.45-1.1L3.24 7.55A.75.75 0 0 1 3.5 6.8h-.75L3 5.5A1.5 1.5 0 0 1 6.5 3Zm0 7a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"
    />
  ),
  remboursements: (
    <path
      d="M10 17a.75.75 0 0 1-.75-.75V4.61L5.42 8.44a.75.75 0 0 1-1.06-1.06l5.25-5.25a.75.75 0 0 1 1.06 0l5.25 5.25a.75.75 0 1 1-1.06 1.06l-3.83-3.83v11.64A.75.75 0 0 1 10 17Z"
    />
  ),
  recouvrement: (
    <path
      d="M11 3.75a1.75 1.75 0 0 0-2.62-1.53l.75.75-.26.47L8.25 3a3 3 0 0 0-1.02.72l-.4.4-.17.2a2 2 0 0 0-.66 1.5v2.93a2 2 0 0 1-.4 1.2l-1.4 1.87a1.75 1.75 0 0 0 1.4 2.78H13.2a2 2 0 0 0 1.78-1.1l1.05-2.1a1.75 1.75 0 0 0-.16-1.88L14.6 9.5a1.75 1.75 0 0 0-1.4-.7H12V4.75a1.75 1.75 0 0 0-1-1.6ZM6.75 14.5v.75a1.75 1.75 0 0 0 3.5 0V14.5h-3.5Z"
    />
  ),
  comptabilite: (
    <path
      d="M4.5 2A1.5 1.5 0 0 0 3 3.5v13A1.5 1.5 0 0 0 4.5 18h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 15.5 2h-11Zm1.75 3.25a.75.75 0 0 0 0 1.5h.5a.75.75 0 0 0 0-1.5h-.5Zm3.5 0a.75.75 0 0 0 0 1.5h4a.75.75 0 0 0 0-1.5h-4Zm-3.5 3.5a.75.75 0 0 0 0 1.5h.5a.75.75 0 0 0 0-1.5h-.5Zm3.5 0a.75.75 0 0 0 0 1.5h4a.75.75 0 0 0 0-1.5h-4Zm-3.5 3.5a.75.75 0 0 0 0 1.5h.5a.75.75 0 0 0 0-1.5h-.5Zm3.5 0a.75.75 0 0 0 0 1.5h4a.75.75 0 0 0 0-1.5h-4Z"
    />
  ),
  reporting: (
    <path
      fillRule="evenodd"
      d="M3 3.5A1.5 1.5 0 0 1 4.5 2h11A1.5 1.5 0 0 1 17 3.5v13a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 16.5v-13ZM5.25 8a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0v-4.5a.75.75 0 0 1 .75-.75Zm3.5-2a.75.75 0 0 1 .75.75v6.5a.75.75 0 0 1-1.5 0v-6.5a.75.75 0 0 1 .75-.75Zm3.5 3.25a.75.75 0 0 1 1.5 0v3.75a.75.75 0 0 1-1.5 0v-3.75Zm2.25-4.75a.75.75 0 0 1 .75.75v7.75a.75.75 0 0 1-1.5 0V5.25a.75.75 0 0 1 .75-.75Z"
      clipRule="evenodd"
    />
  ),
  notifications: (
    <path
      fillRule="evenodd"
      d="M10 2a6 6 0 0 0-6 6c0 1.887-.042 3.296-1.115 4.355a1.25 1.25 0 0 0 .855 2.145h3.76a3 3 0 0 0 6 0h3.76a1.25 1.25 0 0 0 .855-2.145C16.042 11.296 16 9.887 16 8a6 6 0 0 0-6-6Zm0 13a1.5 1.5 0 0 1-1.35-.9h2.7A1.5 1.5 0 0 1 10 15Z"
      clipRule="evenodd"
    />
  ),
  utilisateurs: (
    <path d="M10 1.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5ZM2.5 15.25A5.25 5.25 0 0 1 7.75 10h4.5a5.25 5.25 0 0 1 5.25 5.25V15a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v.25Z" />
  ),
  parametrage: (
    <path d="M4 3.5A1.5 1.5 0 0 1 5.5 2h1A1.5 1.5 0 0 1 8 3.5v.44a1.5 1.5 0 0 1 .45.33l.77.45a1.5 1.5 0 0 1 .5 0l.77-.45a1.5 1.5 0 0 1 .45-.33V3.5A1.5 1.5 0 0 1 13.5 2h1a1.5 1.5 0 0 1 1.5 1.5v.5c0 .28.07.55.2.79l.82 1.13c.28.39.32.9.1 1.33l-.2.42a1.5 1.5 0 0 0 .1 1.53l.8 1.15a1.5 1.5 0 0 1-.27 2.04l-.77.62a1.5 1.5 0 0 0-.55 1.3v.44a1.5 1.5 0 0 1-1.5 1.5h-1a1.5 1.5 0 0 1-1.5-1.5v-.44a1.5 1.5 0 0 0-.45-.33l-.77-.45a1.5 1.5 0 0 0-.5 0l-.77.45a1.5 1.5 0 0 0-.45.33v.44a1.5 1.5 0 0 1-1.5 1.5h-1A1.5 1.5 0 0 1 4 16.5v-.44a1.5 1.5 0 0 0-.2-.79L2.98 14.14a1.5 1.5 0 0 1 .1-1.33l.2-.42a1.5 1.5 0 0 0 0-1.53l-.8-1.15a1.5 1.5 0 0 1 .27-2.04l.77-.62a1.5 1.5 0 0 0 .55-1.3v-.44A1.5 1.5 0 0 1 4 3.5Zm6 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
  ),
  facturation: (
    <path
      fillRule="evenodd"
      d="M4.5 2A1.5 1.5 0 0 0 3 3.5v13A1.5 1.5 0 0 0 4.5 18h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 15.5 2h-11ZM6 5.75a.75.75 0 0 1 .75-.75h6.5a.75.75 0 0 1 0 1.5h-6.5A.75.75 0 0 1 6 5.75Zm.75 3.25a.75.75 0 0 0 0 1.5h6.5a.75.75 0 0 0 0-1.5h-6.5ZM6 12.75a.75.75 0 0 1 .75-.75h3.5a.75.75 0 0 1 0 1.5h-3.5a.75.75 0 0 1-.75-.75Z"
      clipRule="evenodd"
    />
  ),
};

function ModuleIcon({ module }: { module: string }) {
  return (
    <svg
      aria-hidden
      className="size-4.5 shrink-0"
      viewBox="0 0 20 20"
      fill="currentColor"
    >
      {MODULE_ICONS[module] ?? (
        <path d="M4.5 3A1.5 1.5 0 0 0 3 4.5v2.6a1.5 1.5 0 0 0 .44 1.06l4.9 4.9V16h2v-2.94l4.9-4.9A1.5 1.5 0 0 0 17 7.1V4.5A1.5 1.5 0 0 0 15.5 3h-11Z" />
      )}
    </svg>
  );
}

/** Icônes du rail vertical (style CloudBoard) — accès rapide aux modules clés. */
const RAIL_LINKS: { label: string; route: string; d: string }[] = [
  {
    label: 'Tableau de bord',
    route: '/bo',
    d: 'M3 4.5A1.5 1.5 0 0 1 4.5 3h3A1.5 1.5 0 0 1 9 4.5v3A1.5 1.5 0 0 1 7.5 9h-3A1.5 1.5 0 0 1 3 7.5v-3Zm8 0A1.5 1.5 0 0 1 12.5 3h3A1.5 1.5 0 0 1 17 4.5v3a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 11 7.5v-3ZM3 12.5A1.5 1.5 0 0 1 4.5 11h3a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 7.5 17h-3A1.5 1.5 0 0 1 3 15.5v-3Zm8 0a1.5 1.5 0 0 1 1.5-1.5h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3Z',
  },
  {
    label: 'Demandes de crédit',
    route: '/bo/demandes',
    d: 'M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm0-3a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-3a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  },
  {
    label: 'Reporting',
    route: '/bo/reporting',
    d: 'M10.75 2.75a.75.75 0 0 0-1.5 0v8.44L6.44 8.34a.75.75 0 1 0-1.06 1.06l4.25 4.25a.75.75 0 0 0 1.06 0l4.25-4.25a.75.75 0 1 0-1.06-1.06l-2.81 2.81V2.75ZM4.75 16.25a.75.75 0 0 0 0 1.5h10.5a.75.75 0 0 0 0-1.5H4.75Z',
  },
  {
    label: 'Recouvrement',
    route: '/bo/recouvrement',
    d: 'M7.5 3.75A1.5 1.5 0 0 1 9 2.25h2a1.5 1.5 0 0 1 1.5 1.5v.75H16a.75.75 0 0 1 0 1.5h-.75l-.72 10.1a2.25 2.25 0 0 1-2.25 2.15h-6.56a2.25 2.25 0 0 1-2.25-2.15l-.72-10.1H4a.75.75 0 0 1 0-1.5h3.5v-.75ZM9.75 6.75a.75.75 0 0 1 .75.75v6a.75.75 0 0 1-1.5 0v-6a.75.75 0 0 1 .75-.75Zm2.25.75v6a.75.75 0 0 0 1.5 0v-6a.75.75 0 0 0-1.5 0Z',
  },
  {
    label: 'Notifications',
    route: '/bo/notifications',
    d: 'M10 2a6 6 0 0 0-6 6c0 1.887-.042 3.296-1.115 4.355a1.25 1.25 0 0 0 .855 2.145h3.76a3 3 0 0 0 6 0h3.76a1.25 1.25 0 0 0 .855-2.145C16.042 11.296 16 9.887 16 8a6 6 0 0 0-6-6Zm0 13a1.5 1.5 0 0 1-1.35-.9h2.7A1.5 1.5 0 0 1 10 15Z',
  },
];

/** Barre latérale « CloudBoard » — dégradé violet sombre, entrée active en violet plein. */
export function Sidebar({ groups, tenantLabel, onNavigate }: SidebarProps) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Navigation principale"
      className="from-[#1A1225] to-[#2D1B3D] flex h-full flex-col bg-gradient-to-br"
    >
      <div className="flex min-h-0 flex-1">
        {/* Rail d'icônes vertical (style CloudBoard) */}
        <nav
          aria-label="Navigation rapide"
          className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-white/10 py-5"
        >
          {RAIL_LINKS.map(({ label, route, d }, i) => {
            const active = pathname === route;
            return (
              <Link
                key={route}
                href={route}
                onClick={onNavigate}
                aria-label={label}
                className={`grid size-9 place-items-center rounded-xl transition-colors ${
                  active || (i === 0 && pathname === '/bo')
                    ? 'bg-white/10 text-white'
                    : 'text-violet-200/40 hover:bg-white/5 hover:text-violet-100'
                }`}
              >
                <svg aria-hidden className="size-5" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d={d} clipRule="evenodd" />
                </svg>
              </Link>
            );
          })}
        </nav>

        {/* Contenu de la sidebar */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Marque */}
          <div className="flex items-center gap-3 px-5 pt-6 pb-7">
            <span className="from-violet-500 to-fuchsia-500 grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-sm font-bold text-white shadow-lg shadow-violet-500/25">
              A
            </span>
            <div className="min-w-0">
              <p className="font-display truncate text-sm leading-tight font-semibold text-white">
                Asuka
              </p>
              <p className="truncate text-xs leading-tight text-violet-200/50">
                {tenantLabel ?? 'Back-office'}
              </p>
            </div>
          </div>

          {/* Menus */}
          <div className="scrollbar-none min-h-0 flex-1 space-y-6 overflow-y-auto px-3 pb-4">
            {groups.map(group => (
              <div key={group.name} className="min-w-0">
                <p className="px-2.5 pb-2 text-[11px] font-semibold tracking-widest text-violet-200/40 uppercase">
                  {group.name}
                </p>
                <ul className="space-y-0.5">
                  {group.entries.map(entry => {
                    const active = pathname === entry.route;
                    return (
                      <li key={entry.route}>
                        <Link
                          href={entry.route}
                          onClick={onNavigate}
                          aria-current={active ? 'page' : undefined}
                          className={`relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition-all duration-150 ease-out ${
                            active
                              ? 'from-violet-500 to-purple-500 bg-gradient-to-r font-medium text-white shadow-lg shadow-violet-500/25 ring-1 ring-white/20 ring-inset'
                              : 'text-violet-200/60 hover:bg-white/[0.06] hover:text-white'
                          }`}
                        >
                          <span
                            className={`transition-colors ${
                              active ? 'text-white' : 'text-violet-200/40'
                            }`}
                          >
                            <ModuleIcon module={entry.module} />
                          </span>
                          <span className="truncate">{entry.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          {/* Pied */}
          <div className="border-t border-white/10 px-5 py-4">
            <p className="text-[11px] text-violet-200/40">Session sécurisée · RLS multi-tenant</p>
            <p className="text-[11px] text-violet-200/30">Asuka · v0.1</p>
          </div>
        </div>
      </div>
    </nav>
  );
}
