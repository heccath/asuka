'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';

import type { MenuGroup } from '../../lib/menu';
import { Avatar } from '../ui';
import { ApiStatus } from './ApiStatus';
import { Sidebar } from './Sidebar';

export interface AppShellProps {
  groups: MenuGroup[];
  children: ReactNode;
  user: {
    name: string;
    roleLabel: string;
    email: string;
  };
  tenantLabel?: string;
  notificationCount?: number;
}

/** Coquille du back-office : sidebar, header avec profil et notifications. */
export function AppShell({
  groups,
  children,
  user,
  tenantLabel,
  notificationCount = 0,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Sidebar — desktop */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
        <Sidebar groups={groups} tenantLabel={tenantLabel} />
      </aside>

      {/* Sidebar — mobile (drawer) */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Fermer le menu"
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl">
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
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
          <button
            type="button"
            aria-label="Ouvrir le menu"
            className="grid size-9 place-items-center rounded-md text-slate-500 hover:bg-slate-100 lg:hidden"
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

          <div className="min-w-0 flex-1" />

          {/* État de l'API (NEXT_PUBLIC_API_URL → port 4004) */}
          <ApiStatus />

          {/* Notifications */}
          <Link
            href="/bo/notifications"
            aria-label={`Notifications (${notificationCount} non lues)`}
            className="relative grid size-9 place-items-center rounded-md text-slate-500 hover:bg-slate-100"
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

          {/* Profil */}
          <Link
            href="/bo/profil"
            className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-slate-100"
          >
            <Avatar name={user.name} size="sm" />
            <span className="hidden text-left sm:block">
              <span className="block text-sm leading-tight font-medium text-slate-800">
                {user.name}
              </span>
              <span className="block text-xs leading-tight text-slate-500">{user.roleLabel}</span>
            </span>
          </Link>
        </header>

        {/* Contenu */}
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
