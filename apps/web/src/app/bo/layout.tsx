import type { ReactNode } from 'react';

import { AppShell } from '../../components/layout/AppShell';
import { filterMenu } from '../../lib/menu';

// Permissions de démonstration : super admin opérateur (tous les modules) —
// en production, /api/v1/me renvoie les permissions réelles de l'utilisateur
// et le menu déjà filtré (route me.ts, SP2-T3). L'URL de l'API vient de
// NEXT_PUBLIC_API_URL (src/lib/api.ts) ; le branchement /me nécessite l'auth.
const DEMO_PERMISSIONS: { module: string; action: string }[] = [
  'tableau_de_bord',
  'prospects',
  'clients',
  'demandes',
  'credits',
  'groupes',
  'tontines',
  'epargne',
  'caisse',
  'recouvrement',
  'comptabilite',
  'reporting',
  'notifications',
  'utilisateurs',
  'parametrage',
].flatMap(module => ['lire', 'creer', 'modifier'].map(action => ({ module, action })));

const groups = filterMenu(DEMO_PERMISSIONS);

export default function BoLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell
      groups={groups}
      tenantLabel="IMF Dakar · démo"
      user={{
        name: 'Mamadou Ndiaye',
        roleLabel: 'Super admin opérateur',
        email: 'm.ndiaye@imf-dakar.sn',
      }}
      notificationCount={3}
    >
      {children}
    </AppShell>
  );
}
