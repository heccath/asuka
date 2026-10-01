// Mon profil (SC-BO-02) — identité, rattachement et droits réels chargés par
// AuthGate via GET /api/v1/me. Mode démo : repli local.
'use client';

import { useMemo } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { Avatar, Badge, Card, PageHeader } from '../../../components/ui';
import { DetailGrid } from '../../../components/ui/DetailGrid';

const DEMO_PERMISSIONS: [string, string][] = [
  ['tableau_de_bord', 'lire, exporter'],
  ['clients', 'lire, créer, modifier'],
  ['credits', 'lire, approuver, exporter'],
  ['caisse', 'lire, exécuter'],
  ['reporting', 'lire, exporter, configurer'],
  ['utilisateurs', 'lire, configurer'],
];

export default function ProfilPage() {
  const { user, operator, structure, permissions, isDemo } = useSession();

  const grouped = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const p of permissions) {
      const actions = map.get(p.module) ?? [];
      if (!actions.includes(p.action)) actions.push(p.action);
      map.set(p.module, actions);
    }
    return [...map.entries()];
  }, [permissions]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Back-office · ${isDemo ? 'IMF Dakar' : (operator?.name ?? '')}`}
        title="Mon profil"
        description={
          <>
            Identité, rattachement et droits d&apos;accès (SC-BO-02).{' '}
            {isDemo ? '— mode démonstration' : '— Données API'}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="Identité">
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <Avatar name={user?.name ?? ''} size="lg" />
            <div>
              <p className="text-ink font-semibold">{user?.name ?? '—'}</p>
              <p className="text-muted text-sm">{user?.email ?? '—'}</p>
            </div>
            <Badge tone="brand">{user?.roleLabel ?? 'Opérateur'}</Badge>
          </div>
          <div className="border-hairline mt-4 border-t pt-4">
            <DetailGrid
              items={[
                ['Structure', structure?.name ?? '—'],
                ['Opérateur', operator ? `${operator.code} · ${operator.name}` : '—'],
                ['Statut', 'Actif'],
              ]}
            />
          </div>
        </Card>

        <Card
          title="Rattachement"
          subtitle="Scopage par structure (migration 0005)"
          className="lg:col-span-2"
        >
          <div className="space-y-3 text-sm">
            {[
              [
                structure?.name ?? (isDemo ? 'Siège — IMF Dakar' : 'Aucune structure'),
                structure
                  ? 'Vous êtes rattaché à cette structure — les requêtes sont scopées RLS sur votre sous-arbre (actors.md §2).'
                  : isDemo
                    ? 'Vue consolidée de toutes les agences — sous-arbre transitif (actors.md §2).'
                    : 'Aucun rattachement structurel — accès limité au périmètre autorisé.',
              ],
              [
                'Portée',
                'Les requêtes sont scopées RLS par structure : vous ne voyez que votre sous-arbre.',
              ],
              ['Délégations', 'Aucune délégation active.'],
            ].map(([title, desc]) => (
              <div key={title} className="border-hairline bg-elevated rounded-xl border p-3">
                <p className="text-ink font-medium">{title}</p>
                <p className="text-muted mt-0.5">{desc}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card title="Permissions" subtitle="Menu dynamique construit côté serveur (actors.md §6.1)">
        <div className="flex flex-wrap gap-2">
          {(isDemo ? DEMO_PERMISSIONS : grouped).map(([module, actions]) => (
            <div key={module} className="border-hairline rounded-xl border px-3 py-2 text-sm">
              <span className="text-ink font-medium">{module}</span>
              <span className="text-muted"> · {actions}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
