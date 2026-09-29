'use client';

// Console plateforme — Les Profils (Super Admin)
// Liste les profils (rôles) avec leurs actions — lecture seule pour le super admin plateforme.
// Branché sur /api/v1/roles en mode réel ; données de démonstration en repli.
// Le super admin voit les profils templates (isTemplate) et le décompte des permissions.

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { Badge, Button, Card, DataTable, PageHeader, type Column } from '../../../components/ui';
import { DetailGrid } from '../../../components/ui/DetailGrid';
import { Modal } from '../../../components/ui/Modal';
import { ApiError } from '../../../lib/api';
import { fetchRoles, type ApiRole } from '../../../lib/roles';

interface RoleRow {
  id: string;
  code: string;
  nom: string;
  template: boolean;
  membres: number;
  permissions: { module: string; action: string }[];
}

const DEMO_ROLES: RoleRow[] = [
  {
    id: 'R0',
    code: 'super_admin',
    nom: 'Administrateur plateforme',
    template: true,
    membres: 2,
    permissions: [
      { module: 'tableau_de_bord', action: 'lire' },
      { module: 'billing', action: 'lire' },
      { module: 'caisse', action: 'lire' },
      { module: 'roles', action: 'lire' },
    ],
  },
  {
    id: 'R1',
    code: 'dg',
    nom: 'Directeur général',
    template: true,
    membres: 1,
    permissions: [
      { module: 'parametrage', action: 'configurer' },
      { module: 'utilisateurs', action: 'lire' },
    ],
  },
  {
    id: 'R2',
    code: 'comptable',
    nom: 'Comptable',
    template: true,
    membres: 1,
    permissions: [{ module: 'comptabilite', action: 'lire' }],
  },
  {
    id: 'R3',
    code: 'caissier',
    nom: 'Caissier',
    template: true,
    membres: 2,
    permissions: [{ module: 'caisse', action: 'encaisser' }],
  },
  {
    id: 'R4',
    code: 'agent',
    nom: 'Agent de terrain',
    template: true,
    membres: 2,
    permissions: [{ module: 'clients', action: 'lire' }],
  },
  {
    id: 'R5',
    code: 'risques',
    nom: 'Risques & conformité',
    template: true,
    membres: 1,
    permissions: [{ module: 'clients', action: 'lire' }],
  },
  {
    id: 'R6',
    code: 'comite',
    nom: 'Comité de crédit',
    template: true,
    membres: 3,
    permissions: [{ module: 'credits', action: 'evaluer' }],
  },
  {
    id: 'R7',
    code: 'recouvrement',
    nom: 'Agent de recouvrement',
    template: true,
    membres: 1,
    permissions: [{ module: 'recouvrement', action: 'executer' }],
  },
];

export default function ProfilsPage() {
  const { isDemo } = useSession();
  const [roles, setRoles] = useState<RoleRow[]>(DEMO_ROLES);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<RoleRow | null>(null);

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    void (async () => {
      try {
        const list: ApiRole[] = await fetchRoles();
        if (cancelled) return;
        setRoles(
          list.map(r => ({
            id: r.id,
            code: r.code,
            nom: r.name,
            template: r.isTemplate,
            membres: r.members,
            permissions: r.permissions,
          }))
        );
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les profils.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  const columns: Column<RoleRow>[] = [
    {
      key: 'code',
      header: 'Code',
      render: row => <span className="tabular text-xs">{row.code}</span>,
    },
    {
      key: 'nom',
      header: 'Profil',
      sortable: true,
      render: row => <span className="font-medium">{row.nom}</span>,
    },
    {
      key: 'template',
      header: 'Type',
      align: 'center',
      render: row => (
        <Badge tone={row.template ? 'neutral' : 'brand'}>
          {row.template ? 'Template' : 'Personnalisé'}
        </Badge>
      ),
    },
    { key: 'membres', header: 'Membres', align: 'center', render: row => row.membres },
    {
      key: 'permissions',
      header: 'Actions',
      render: row => (
        <span className="tabular text-xs text-slate-400">{row.permissions.length} action(s)</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Console plateforme"
        title="Les Profils"
        description={
          <>
            Référentiel des profils (rôles) et de leurs actions —{' '}
            {liveLoaded
              ? 'synchronisé avec l’API.'
              : isDemo
                ? 'mode démo : données fictives.'
                : 'chargement…'}
          </>
        }
      />

      {error ? (
        <p
          role="alert"
          className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      <Card
        title="Profils de la plateforme"
        subtitle={`${roles.length} profil(s) — clic sur une ligne pour voir les actions`}
      >
        <DataTable
          columns={columns}
          data={roles}
          rowKey={r => r.id}
          onRowClick={row => setDetail(row)}
        />
      </Card>

      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail?.nom ?? 'Profil'}
        description={
          detail
            ? `${detail.code} · ${detail.template ? 'template' : 'personnalisé'} · ${detail.membres} membre(s)`
            : undefined
        }
        footer={
          detail ? (
            <Button variant="secondary" onClick={() => setDetail(null)}>
              Fermer
            </Button>
          ) : null
        }
      >
        {detail ? (
          <div className="space-y-4">
            <DetailGrid
              items={[
                ['Code', detail.code],
                ['Nom', detail.nom],
                ['Type', detail.template ? 'Template' : 'Personnalisé'],
                ['Membres', String(detail.membres)],
                ['Actions', String(detail.permissions.length)],
              ]}
            />
            <div>
              <p className="text-sm font-medium text-slate-300">
                Actions autorisées ({detail.permissions.length})
              </p>
              {detail.permissions.length === 0 ? (
                <p className="mt-1 text-xs text-slate-400">Aucune action — profil vide.</p>
              ) : (
                <div className="mt-2 space-y-2">
                  {Object.entries(
                    detail.permissions.reduce<Record<string, string[]>>((acc, p) => {
                      (acc[p.module] ??= []).push(p.action);
                      return acc;
                    }, {})
                  ).map(([mod, acts]) => (
                    <div
                      key={mod}
                      className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2"
                    >
                      <p className="text-xs font-semibold text-slate-400">{mod}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {acts.map(a => (
                          <Badge key={a} tone="success">
                            {a}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
