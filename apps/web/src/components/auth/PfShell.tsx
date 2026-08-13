'use client';

// Coquille de la console plateforme : barre supérieure sobre (marque, état de
// l'API, utilisateur + déconnexion) au-dessus du contenu de la console.
import Link from 'next/link';
import type { ReactNode } from 'react';

import { ApiStatus } from '../layout/ApiStatus';

import { useSession } from './AuthGate';

export function PfShell({ children }: { children: ReactNode }) {
  const { user, tenant, isDemo, demoNotice, logout } = useSession();

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="border-b border-slate-800 bg-slate-950">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-3">
            <span className="from-primary-500 to-primary-700 grid size-9 place-items-center rounded-lg bg-gradient-to-br text-sm font-bold text-white">
              A
            </span>
            <div>
              <p className="font-display text-sm leading-tight font-semibold text-white">Asuka</p>
              <p className="text-xs leading-tight text-slate-400">Console plateforme</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <ApiStatus />
            <Link
              href="/bo"
              className="rounded-md px-3 py-1.5 text-sm text-slate-300 hover:bg-white/10 hover:text-white"
            >
              Back-office
            </Link>
            <div className="hidden text-right sm:block">
              <p className="text-sm leading-tight font-medium text-white">{user?.name}</p>
              <p className="text-xs leading-tight text-slate-400">
                {isDemo ? 'Mode démo' : tenant ? `${tenant.name} · ${tenant.code}` : 'Plateforme'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-white/10 hover:text-white"
            >
              Se déconnecter
            </button>
          </div>
        </div>
      </header>

      {demoNotice ? (
        <div className="border-b border-warning/20 bg-warning-bg px-6 py-2 text-center text-sm font-medium text-warning">
          {demoNotice}
        </div>
      ) : null}

      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
