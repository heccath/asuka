import type { ReactNode } from 'react';

import { AuthGate } from '../../components/auth/AuthGate';
import { PfShell } from '../../components/auth/PfShell';

// Console plateforme protégée (même session que le back-office).
export default function PfLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <PfShell>{children}</PfShell>
    </AuthGate>
  );
}
