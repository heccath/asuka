'use client';

// Section Rôles & profils : les 9 profils opérateur provisionnés à la création
// (aucun rôle personnalisé côté plateforme — configurable dans le back-office).
import { Badge, Card } from '../../../../../components/ui';
import { ROLE_LABEL, ROLE_OPTIONS, type TenantRow } from '../../shared';

interface RolesSectionProps {
  tenant: TenantRow | null;
}

export function RolesSection({ tenant }: RolesSectionProps) {
  if (!tenant) return null;
  return (
    <Card title="Rôles & profils" subtitle="profils provisionnés à la création de l'opérateur">
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {ROLE_OPTIONS.map(role => (
          <li key={role} className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2.5">
            <span className="text-sm font-medium text-slate-700">{ROLE_LABEL[role] ?? role}</span>
            <Badge tone="success">provisionné</Badge>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-slate-400">
        Les permissions de chaque profil sont configurables dans le back-office de l&apos;opérateur
        (paramètres → rôles) — la console plateforme ne les expose pas individuellement.
      </p>
    </Card>
  );
}
