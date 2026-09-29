'use client';

// Coquille de la console plateforme — refonte Phase B : sidebar en dégradé
// violet (même style que le back-office) + header avec fil d'Ariane, état API
// et profil. Le menu de la console est fixe (le super admin voit tout).
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode } from 'react';

import { ApiStatus } from '../layout/ApiStatus';

import { useSession } from './AuthGate';

interface PfMenuEntry {
  label: string;
  route: string;
  d: string;
}

const PF_MENU: PfMenuEntry[] = [
  {
    label: 'Tableau de bord',
    route: '/pf',
    d: 'M3 4.5A1.5 1.5 0 0 1 4.5 3h3A1.5 1.5 0 0 1 9 4.5v3A1.5 1.5 0 0 1 7.5 9h-3A1.5 1.5 0 0 1 3 7.5v-3Zm8 0A1.5 1.5 0 0 1 12.5 3h3A1.5 1.5 0 0 1 17 4.5v3a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 11 7.5v-3ZM3 12.5A1.5 1.5 0 0 1 4.5 11h3a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 7.5 17h-3A1.5 1.5 0 0 1 3 15.5v-3Zm8 0a1.5 1.5 0 0 1 1.5-1.5h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3Z',
  },
  {
    label: 'Opérateurs',
    route: '/pf/operateurs',
    d: 'M3 4.25A1.75 1.75 0 0 1 4.75 2.5h10.5A1.75 1.75 0 0 1 17 4.25v11.5A1.75 1.75 0 0 1 15.25 17.5H4.75A1.75 1.75 0 0 1 3 15.75V4.25Zm3.5 1.5a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 0-1.5h-3Zm6 0a.75.75 0 0 0 0 1.5h1a.75.75 0 0 0 0-1.5h-1Zm-6 4a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 0-1.5h-3Zm6 0a.75.75 0 0 0 0 1.5h1a.75.75 0 0 0 0-1.5h-1Zm-6 4a.75.75 0 0 0 0 1.5h3a.75.75 0 0 0 0-1.5h-3Zm6 0a.75.75 0 0 0 0 1.5h1a.75.75 0 0 0 0-1.5h-1Z',
  },
  {
    label: 'Supervision',
    route: '/pf/supervision',
    d: 'M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z M.664 10.59a1.65 1.65 0 0 1 0-1.18C2.425 5.08 5.96 3 10 3c4.04 0 7.575 2.08 9.336 6.41.144.363.144.777 0 1.18C17.575 14.92 14.04 17 10 17c-4.04 0-7.575-2.08-9.336-6.41Zm8.885 4.16a5.75 5.75 0 0 1-5.4-4.75 4.5 4.5 0 0 1 5.4-6.36 4.5 4.5 0 0 1 0 9.36 5.74 5.74 0 0 0 0 1.75Z',
  },
  {
    label: 'Facturation',
    route: '/pf/facturation',
    d: 'M4.5 2A1.5 1.5 0 0 0 3 3.5v13A1.5 1.5 0 0 0 4.5 18h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 15.5 2h-11ZM6 5.75a.75.75 0 0 1 .75-.75h6.5a.75.75 0 0 1 0 1.5h-6.5A.75.75 0 0 1 6 5.75Zm.75 3.25a.75.75 0 0 0 0 1.5h6.5a.75.75 0 0 0 0-1.5h-6.5ZM6 12.75a.75.75 0 0 1 .75-.75h3.5a.75.75 0 0 1 0 1.5h-3.5a.75.75 0 0 1-.75-.75Z',
  },
  {
    label: 'Utilisateurs plateforme',
    route: '/pf/utilisateurs',
    d: 'M10 1.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5ZM2.5 15.25A5.25 5.25 0 0 1 7.75 10h4.5a5.25 5.25 0 0 1 5.25 5.25V15a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v.25Z',
  },
  {
    label: 'Les Profils',
    route: '/pf/profils',
    d: 'M7.5 3.75A1.5 1.5 0 0 1 9 2.25h2a1.5 1.5 0 0 1 1.5 1.5v.75H16a.75.75 0 0 1 0 1.5h-.75l-.72 10.1a2.25 2.25 0 0 1-2.25 2.15h-6.56a2.25 2.25 0 0 1-2.25-2.15l-.72-10.1H4a.75.75 0 0 1 0-1.5h3.5v-.75ZM9.75 6.75a.75.75 0 0 1 .75.75v6a.75.75 0 0 1-1.5 0v-6a.75.75 0 0 1 .75-.75Zm2.25.75v6a.75.75 0 0 0 1.5 0v-6a.75.75 0 0 0-1.5 0Z M10 13.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z',
  },
  {
    label: 'Journal d’audit',
    route: '/pf/audit',
    d: 'M12 2.5a1.5 1.5 0 0 0-1.06.44l-2.4 2.4A1.5 1.5 0 0 0 8 6.4v7.2a1.5 1.5 0 0 0 1.5 1.5H15a1.5 1.5 0 0 0 1.5-1.5v-1.1a1.5 1.5 0 0 0-1.5-1.5h-2a1 1 0 0 1-1-1v-.6a1 1 0 0 1 1-1h2A1.5 1.5 0 0 0 16.5 6.9v-2.4A2 2 0 0 0 14.5 2.5H12Zm-7.75 2A.75.75 0 0 1 5 3.75h3.5a.75.75 0 0 1 0 1.5H5a.75.75 0 0 0-.75.75v8.25c0 .41.34.75.75.75H5.5v-2.25c0-1.24 1-2.25 2.25-2.25h.6a.75.75 0 0 1 0 1.5h-.6a.75.75 0 0 0-.75.75V15c0 .41.34.75.75.75h8.25a.75.75 0 0 0 .75-.75v-1.25h-2.25a2.25 2.25 0 0 0-2.25 2.25v1.5a.75.75 0 0 1-1.5 0V14A2.25 2.25 0 0 0 9.25 11.75h-.9a2.25 2.25 0 0 0-2.25 2.25V15H5A2.25 2.25 0 0 1 2.75 12.75v-8.25H4.25Z',
  },
];

export function PfShell({ children }: { children: ReactNode }) {
  const { user, isDemo, tenant, demoNotice, logout } = useSession();
  const pathname = usePathname();
  const active = PF_MENU.find(e => e.route === pathname);

  return (
    <div className="flex min-h-screen bg-slate-900">
      {/* Sidebar console */}
      <aside className="sticky top-0 hidden h-screen w-[300px] shrink-0 border-r border-white/10 lg:block">
        <nav
          aria-label="Navigation console plateforme"
          className="flex h-full flex-col bg-gradient-to-br from-[#1A1225] to-[#2D1B3D]"
        >
          <div className="flex items-center gap-3 px-5 pt-6 pb-7">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 text-sm font-bold text-white shadow-lg shadow-violet-500/25">
              A
            </span>
            <div className="min-w-0">
              <p className="font-display truncate text-sm leading-tight font-semibold text-white">
                Asuka
              </p>
              <p className="truncate text-xs leading-tight text-violet-200/50">
                Console plateforme
              </p>
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
            <p className="px-2.5 pb-2 text-[11px] font-semibold tracking-widest text-violet-200/40 uppercase">
              Super admin
            </p>
            <ul className="space-y-0.5">
              {PF_MENU.map(entry => {
                const isActive = pathname === entry.route;
                return (
                  <li key={entry.route}>
                    <Link
                      href={entry.route}
                      aria-current={isActive ? 'page' : undefined}
                      className={`relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition-colors ${
                        isActive
                          ? 'bg-gradient-to-r from-violet-500 to-purple-500 font-medium text-white shadow-lg shadow-violet-500/25'
                          : 'text-violet-200/60 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <span className={isActive ? 'text-white' : 'text-violet-200/40'}>
                        <svg
                          aria-hidden
                          className="size-4.5 shrink-0"
                          viewBox="0 0 20 20"
                          fill="currentColor"
                        >
                          <path fillRule="evenodd" d={entry.d} clipRule="evenodd" />
                        </svg>
                      </span>
                      <span className="truncate">{entry.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="border-t border-white/10 px-5 py-4">
            <p className="text-[11px] text-violet-200/40">Session sécurisée · RLS multi-tenant</p>
            <p className="text-[11px] text-violet-200/30">Asuka · Plateforme</p>
          </div>
        </nav>
      </aside>

      {/* Panneau principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-white/[0.06] bg-[#0a0e17]/85 px-4 backdrop-blur-md sm:px-6">
          <nav aria-label="Fil d'Ariane" className="hidden items-center gap-1.5 text-sm sm:flex">
            <span className="text-slate-400">Console plateforme</span>
            <svg
              aria-hidden
              className="size-3.5 text-slate-300"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fillRule="evenodd"
                d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.17 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
                clipRule="evenodd"
              />
            </svg>
            <span className="font-medium text-violet-600">{active?.label ?? 'Console'}</span>
          </nav>

          <div className="min-w-0 flex-1" />

          <Link
            href="/bo"
            className="hidden rounded-xl px-3 py-1.5 text-sm font-semibold text-slate-400 hover:bg-slate-200/70 md:inline-flex"
          >
            Back-office
          </Link>
          <ApiStatus />

          <div className="hidden text-right sm:block">
            <p className="text-sm leading-tight font-medium text-slate-200">{user?.name}</p>
            <p className="text-xs leading-tight text-slate-400">
              {isDemo
                ? 'Mode démo'
                : tenant
                  ? `${tenant.name} · ${tenant.code}`
                  : 'Super admin plateforme'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-xl border border-white/10 bg-slate-950 px-3 py-1.5 text-sm font-medium text-slate-300 shadow-sm transition-colors hover:bg-slate-800"
          >
            Se déconnecter
          </button>
        </header>

        {demoNotice ? (
          <div className="border-warning/20 bg-warning-bg text-warning border-b px-6 py-2 text-center text-sm font-medium">
            {demoNotice}
          </div>
        ) : null}

        <main className="min-w-0 flex-1 px-4 py-8 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
