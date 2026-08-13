import type { ReactNode } from 'react';

import { AuthGate } from '../../components/auth/AuthGate';
import { BoShell } from '../../components/auth/BoShell';

// Back-office protégé : le profil, le menu et le tenant viennent de la session
// (AuthGate → /api/v1/me, ou mode démo via le bouton « Explorer la démo » de
// la page de connexion). Sans session → redirection /login.
export default function BoLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <BoShell>{children}</BoShell>
    </AuthGate>
  );
}
