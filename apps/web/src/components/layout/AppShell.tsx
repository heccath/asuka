'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';

import type { MenuGroup } from '../../lib/menu';
import { Avatar, Badge } from '../ui';

import { ApiStatus } from './ApiStatus';
import { ScopeSelector } from './ScopeSelector';
import { Sidebar } from './Sidebar';
import { ThemeToggle } from './ThemeToggle';

export interface AppShellProps {
  groups: MenuGroup[];
  children: ReactNode;
  user: {
    name: string;
    roleLabel: string;
    email: string;
    roles: { code: string; name: string }[];
  };
  tenantLabel?: string;
  notificationCount?: number;
  /** Déconnexion (session AuthGate) — affichée dans le menu profil. */
  onLogout?: () => Promise<void> | void;
  /** Bandeau d'avertissement (repli démo, API injoignable). */
  demoNotice?: string | null;
}

/** Coquille « CloudBoard » : sidebar en dégradé violet sombre, header clair. */
export function AppShell({
  groups,
  children,
  user,
  tenantLabel,
  notificationCount = 0,
  onLogout,
  demoNotice,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const pathname = usePathname();

  // Fil d'Ariane dérivé du menu (groupe / libellé de l'entrée courante).
  const crumb = useMemo(() => {
    const active = groups.flatMap(g => g.entries).find(e => e.route === pathname);
    if (!active) return null;
    const group = groups.find(g => g.entries.some(e => e.route === pathname));
    return { group: group?.name, label: active.label };
  }, [groups, pathname]);

  return (
    <div className="bg-canvas flex min-h-screen">
      {/* Sidebar — desktop */}
      <aside className="border-hairline sticky top-0 hidden h-screen w-[300px] shrink-0 border-r lg:block">
        <Sidebar groups={groups} tenantLabel={tenantLabel} />
      </aside>

      {/* Sidebar — mobile (drawer) */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Fermer le menu"
            className="bg-surface/60 absolute inset-0"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-[300px] shadow-2xl">
            <Sidebar
              groups={groups}
              tenantLabel={tenantLabel}
              onNavigate={() => setMobileOpen(false)}
            />
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="border-hairline bg-canvas/85 sticky top-0 z-30 flex h-16 items-center gap-3 border-b px-4 backdrop-blur-md sm:px-6">
          <button
            type="button"
            aria-label="Ouvrir le menu"
            className="text-muted hover:bg-subtle grid size-9 place-items-center rounded-xl lg:hidden"
            onClick={() => setMobileOpen(true)}
          >
            <svg aria-hidden className="size-5" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M2 4.75A.75.75 0 0 1 2.75 4h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 4.75Zm0 5.25A.75.75 0 0 1 2.75 9h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 10Zm0 5.25a.75.75 0 0 1 .75-.75h14.5a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1-.75-.75Z"
                clipRule="evenodd"
              />
            </svg>
          </button>

          <div className="min-w-0 flex-1">
            {crumb ? (
              <nav
                aria-label="Fil d'Ariane"
                className="hidden items-center gap-1.5 text-sm sm:flex"
              >
                <span className="text-muted">Back-office</span>
                {crumb.group ? (
                  <>
                    <svg
                      aria-hidden
                      className="text-muted size-3.5"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                    >
                      <path
                        fillRule="evenodd"
                        d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.17 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
                        clipRule="evenodd"
                      />
                    </svg>
                    <span className="text-muted">{crumb.group}</span>
                  </>
                ) : null}
                <svg
                  aria-hidden
                  className="text-muted size-3.5"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.17 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
                    clipRule="evenodd"
                  />
                </svg>
                <span className="text-accent-hover font-medium">{crumb.label}</span>
              </nav>
            ) : null}
          </div>

          {/* Console plateforme — super admin (onboarding opérateurs, supervision) */}
          <Link
            href="/pf"
            className="text-accent-hover hover:bg-accent-soft hidden items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold transition-colors md:inline-flex"
          >
            <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
              <path d="M2.75 4.5A1.75 1.75 0 0 1 4.5 2.75h11a1.75 1.75 0 0 1 1.75 1.75v6a1.75 1.75 0 0 1-1.75 1.75h-7.25a1 1 0 0 0-.7.3l-2.05 2.04a1 1 0 0 1-1.7-.7V13h-.3A1.75 1.75 0 0 1 2.75 11.25v-6.75Z" />
            </svg>
            Console plateforme
          </Link>

          {/* État de l'API (NEXT_PUBLIC_API_URL → port 4004) */}
          <ApiStatus />

          {/* Thème clair/sombre — persisté en localStorage (cf. lib/theme.ts) */}
          <ThemeToggle />

          {/* Périmètre de consultation (plan-structures-agences.md S3) */}
          <ScopeSelector />

          {/* Notifications */}
          <Link
            href="/bo/notifications"
            aria-label={`Notifications (${notificationCount} non lues)`}
            className="text-muted hover:bg-subtle relative grid size-9 place-items-center rounded-xl"
          >
            <svg aria-hidden className="size-5" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M10 2a6 6 0 0 0-6 6c0 1.9-.6 3.3-1.4 4.3a1 1 0 0 0 .8 1.7h13.2a1 1 0 0 0 .8-1.7C16.6 11.3 16 9.9 16 8a6 6 0 0 0-6-6ZM7.6 16.5a2.5 2.5 0 0 0 4.8 0h-4.8Z"
                clipRule="evenodd"
              />
            </svg>
            {notificationCount > 0 ? (
              <span className="bg-danger absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold text-white">
                {notificationCount}
              </span>
            ) : null}
          </Link>

          {/* Profil + déconnexion */}
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              onClick={() => setProfileOpen(v => !v)}
              className="hover:bg-subtle flex items-center gap-2.5 rounded-xl px-2 py-1.5"
            >
              <Avatar name={user.name} size="sm" />
              <span className="hidden text-left sm:block">
                <span className="text-ink block text-sm leading-tight font-medium">
                  {user.name}
                </span>
                <span className="text-muted block text-xs leading-tight">{user.roleLabel}</span>
                {user.roles.length > 0 ? (
                  <span className="mt-0.5 flex flex-wrap gap-1">
                    {user.roles.map(r => (
                      <Badge key={r.code} tone="neutral">
                        {r.name}
                      </Badge>
                    ))}
                  </span>
                ) : null}
              </span>
              <svg
                aria-hidden
                className={`text-muted size-4 transition-transform ${profileOpen ? 'rotate-180' : ''}`}
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.06l3.71-3.83a.75.75 0 1 1 1.08 1.04l-4.25 4.39a.75.75 0 0 1-1.08 0L5.21 8.27a.75.75 0 0 1 .02-1.06Z"
                  clipRule="evenodd"
                />
              </svg>
            </button>

            {profileOpen ? (
              <>
                <button
                  type="button"
                  aria-label="Fermer le menu profil"
                  className="fixed inset-0 z-40 cursor-default"
                  onClick={() => setProfileOpen(false)}
                />
                <div
                  role="menu"
                  className="shadow-pop border-hairline bg-surface absolute right-0 z-50 mt-2 w-60 rounded-2xl border p-1.5"
                >
                  <div className="border-hairline border-b px-3 py-2.5">
                    <p className="text-ink truncate text-sm font-medium">{user.name}</p>
                    <p className="text-muted truncate text-xs">{user.email}</p>
                  </div>
                  <Link
                    role="menuitem"
                    href="/bo/profil"
                    onClick={() => setProfileOpen(false)}
                    className="text-ink hover:bg-subtle mt-1 block rounded-xl px-3 py-2 text-sm"
                  >
                    Mon profil
                  </Link>
                  {onLogout ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                        void onLogout();
                      }}
                      className="text-danger hover:bg-danger-bg block w-full rounded-xl px-3 py-2 text-left text-sm"
                    >
                      Se déconnecter
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>
        </header>

        {/* Bandeau démo (repli API injoignable) */}
        {demoNotice ? (
          <div className="border-warning/20 bg-warning-bg text-warning border-b px-6 py-2 text-center text-sm font-medium">
            {demoNotice}
          </div>
        ) : null}

        {/* Contenu */}
        <main className="min-w-0 flex-1 px-4 py-8 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
