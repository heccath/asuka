'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';

import type { MenuGroup } from '../../lib/menu';
import { Avatar, Badge } from '../ui';

import { ApiStatus } from './ApiStatus';
import { CommandPalette } from './CommandPalette';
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
  operatorLabel?: string;
  /** Logo opérateur (operator.logo_url) — passé à la Sidebar. */
  logoUrl?: string | null;
  notificationCount?: number;
  /** Déconnexion (session AuthGate) — affichée dans le menu profil. */
  onLogout?: () => Promise<void> | void;
  /** Bandeau d'avertissement (repli démo, API injoignable). */
  demoNotice?: string | null;
}

/** Coquille du back-office : sidebar plate, header de 56 px, contenu centré (≤ 1320 px). */
export function AppShell({
  groups,
  children,
  user,
  operatorLabel,
  logoUrl,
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
      {/* Phase 9 (G3, accessibilité) : lien d'évitement — invisible tant
          qu'il n'a pas le focus clavier, seul moyen de sauter la
          sidebar/l'en-tête avant cette phase. */}
      <a
        href="#main-content"
        className="bg-accent-solid focus-visible:ring-accent sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus-visible:ring-2 focus-visible:outline-none"
      >
        Aller au contenu principal
      </a>
      {/* Sidebar — desktop */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 lg:block">
        <Sidebar groups={groups} operatorLabel={operatorLabel} logoUrl={logoUrl} />
      </aside>

      {/* Sidebar — mobile / tablette (tiroir) */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Fermer le menu"
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-[min(20rem,85vw)] shadow-2xl">
            <Sidebar
              groups={groups}
              operatorLabel={operatorLabel}
              logoUrl={logoUrl}
              onNavigate={() => setMobileOpen(false)}
              header={<ScopeSelector variant="drawer" />}
            />
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header — 56 px, aligné sur la marque de la sidebar */}
        <header className="border-hairline bg-canvas sticky top-0 z-30 flex h-14 items-center gap-2 border-b px-3 sm:gap-3 sm:px-6">
          <button
            type="button"
            aria-label="Ouvrir le menu"
            className="text-muted hover:bg-subtle grid size-10 shrink-0 place-items-center rounded-lg lg:hidden"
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

          {/* Fil d'Ariane : page courante seule en mobile, groupe / page dès sm */}
          <nav
            aria-label="Fil d'Ariane"
            className="flex min-w-0 flex-1 items-center gap-1.5 text-sm"
          >
            {crumb ? (
              <>
                {crumb.group && crumb.group !== crumb.label ? (
                  <>
                    <span className="text-muted hidden truncate lg:inline">{crumb.group}</span>
                    <span aria-hidden className="text-faint hidden lg:inline">
                      /
                    </span>
                  </>
                ) : null}
                <span className="text-ink truncate font-semibold">{crumb.label}</span>
              </>
            ) : null}
          </nav>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
            <CommandPalette groups={groups} />
            <ScopeSelector />
            <ApiStatus />
            <ThemeToggle />

            {/* Notifications */}
            <Link
              href="/bo/notifications"
              aria-label={`Notifications (${notificationCount} non lues)`}
              className="text-muted hover:bg-subtle relative grid size-10 place-items-center rounded-lg sm:size-9"
            >
              <svg aria-hidden className="size-5" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M10 2a6 6 0 0 0-6 6c0 1.9-.6 3.3-1.4 4.3a1 1 0 0 0 .8 1.7h13.2a1 1 0 0 0 .8-1.7C16.6 11.3 16 9.9 16 8a6 6 0 0 0-6-6ZM7.6 16.5a2.5 2.5 0 0 0 4.8 0h-4.8Z"
                  clipRule="evenodd"
                />
              </svg>
              {notificationCount > 0 ? (
                <span className="bg-danger-solid absolute top-1 right-1 grid min-w-4 place-items-center rounded-full px-1 text-[10px] leading-4 font-bold text-white">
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
                aria-label={`Menu de ${user.name}`}
                onClick={() => setProfileOpen(v => !v)}
                className="hover:bg-subtle flex items-center gap-2.5 rounded-lg p-1 md:pr-2"
              >
                <Avatar name={user.name} size="sm" />
                <span className="hidden text-left md:block">
                  <span className="text-ink block text-sm leading-tight font-medium">
                    {user.name}
                  </span>
                  <span className="text-muted block text-xs leading-tight">{user.roleLabel}</span>
                </span>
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
                    className="shadow-pop border-hairline bg-surface absolute right-0 z-50 mt-2 w-64 max-w-[calc(100vw-1.5rem)] rounded-xl border p-1.5"
                  >
                    <div className="border-hairline border-b px-3 py-2.5">
                      <p className="text-ink truncate text-sm font-medium">{user.name}</p>
                      <p className="text-muted truncate text-xs">{user.email}</p>
                      {user.roles.length > 0 ? (
                        <span className="mt-2 flex flex-wrap gap-1">
                          {user.roles.map(r => (
                            <Badge key={r.code} tone="neutral">
                              {r.name}
                            </Badge>
                          ))}
                        </span>
                      ) : null}
                    </div>
                    <Link
                      role="menuitem"
                      href="/bo/profil"
                      onClick={() => setProfileOpen(false)}
                      className="text-ink hover:bg-subtle mt-1 block rounded-lg px-3 py-2 text-sm"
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
                        className="text-danger hover:bg-danger-bg block w-full rounded-lg px-3 py-2 text-left text-sm"
                      >
                        Se déconnecter
                      </button>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </header>

        {/* Bandeau démo (repli API injoignable) */}
        {demoNotice ? (
          <div className="border-warning/20 bg-warning-bg text-warning border-b px-4 py-2 text-center text-sm font-medium">
            {demoNotice}
          </div>
        ) : null}

        {/* Contenu */}
        <main
          id="main-content"
          className="mx-auto w-full max-w-[1320px] min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
