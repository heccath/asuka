'use client';

// Coquille du back-office branchée sur la session réelle (AuthGate) : le
// profil, le menu et l'opérateur viennent de /api/v1/me (ou du mode démo) —
// plus aucune permission en dur dans le layout.
import type { ReactNode } from 'react';

import { AppShell } from '../layout/AppShell';

import { useSession } from './AuthGate';

export function BoShell({ children }: { children: ReactNode }) {
  const { user, groups, operator, demoNotice, logout } = useSession();

  return (
    <AppShell
      groups={groups}
      operatorLabel={operator ? `${operator.name} · ${operator.code}` : undefined}
      logoUrl={operator?.logoUrl ?? undefined}
      user={
        user ?? {
          name: '—',
          roleLabel: '—',
          email: '—',
          roles: [],
        }
      }
      notificationCount={3}
      onLogout={logout}
      demoNotice={demoNotice}
    >
      {children}
    </AppShell>
  );
}
