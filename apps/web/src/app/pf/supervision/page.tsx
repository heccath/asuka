// Supervision plateforme (Phase B — super admin) : santé des opérateurs,
// sessions de support et KPI d'usage. Données de démonstration — branchement
// sur /api/v1/platform/supervision + tenant-health en Phase E.
'use client';

import { useState } from 'react';

import { Badge, Button, Card, DataTable, Modal, StatCard, type Column } from '../../../components/ui';
import { DetailGrid, ViewAction } from '../../../components/ui/DetailGrid';

interface TenantHealthRow {
  id: string;
  tenant: string;
  statut: 'ok' | 'alerte' | 'critique';
  usersActifs: number;
  ca: string;
  derniereActivite: string;
}

const DEMO_HEALTH: TenantHealthRow[] = [
  { id: 'T-1', tenant: 'PILOT1 · IMF Soleil', statut: 'ok', usersActifs: 42, ca: '4,8 M', derniereActivite: 'il y a 5 min' },
  { id: 'T-2', tenant: 'DEMO · IMF Dakar', statut: 'ok', usersActifs: 28, ca: '3,1 M', derniereActivite: 'il y a 12 min' },
  { id: 'T-3', tenant: 'RECIT2 · IMF Nord', statut: 'alerte', usersActifs: 9, ca: '0,9 M', derniereActivite: 'il y a 2 h' },
  { id: 'T-4', tenant: 'SOLEIL · Microfinance SA', statut: 'critique', usersActifs: 0, ca: '—', derniereActivite: 'il y a 3 j' },
];

const STATUS_META: Record<TenantHealthRow['statut'], { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  ok: { label: 'Sain', tone: 'success' },
  alerte: { label: 'Alerte', tone: 'warning' },
  critique: { label: 'Critique', tone: 'danger' },
};

export default function PfSupervisionPage() {
  const [selected, setSelected] = useState<TenantHealthRow | null>(null);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [sessionSent, setSessionSent] = useState(false);

  const columns: Column<TenantHealthRow>[] = [
    { key: 'tenant', header: 'Opérateur', sortable: true, render: row => <span className="font-medium">{row.tenant}</span> },
    {
      key: 'statut',
      header: 'Santé',
      align: 'center',
      render: row => <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>,
    },
    { key: 'usersActifs', header: 'Utilisateurs actifs', align: 'center', render: row => row.usersActifs },
    { key: 'ca', header: 'CA (mois)', align: 'right', render: row => <span className="tabular">{row.ca}</span> },
    { key: 'derniereActivite', header: 'Dernière activité', align: 'right', render: row => row.derniereActivite },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => <ViewAction label={`Santé de ${row.tenant}`} onClick={() => setSelected(row)} />,
    },
  ];

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
            Console plateforme
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Supervision</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Santé des opérateurs, KPI d&apos;usage et sessions de support.
          </p>
        </div>
        <Button size="sm" onClick={() => setSessionOpen(true)}>
          Ouvrir une session de support
        </Button>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Opérateurs sains" value="10" tone="success" />
        <StatCard label="En alerte" value="1" tone="warning" />
        <StatCard label="Critiques" value="1" tone="danger" />
        <StatCard label="Sessions support (mois)" value="7" tone="neutral" />
      </div>

      <Card title="Santé des opérateurs" subtitle="4 opérateurs de démonstration">
        <DataTable columns={columns} data={DEMO_HEALTH} rowKey={r => r.id} />
      </Card>

      {/* Détail santé */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Santé — ${selected.tenant}` : 'Santé'}
        description={selected ? `Statut : ${STATUS_META[selected.statut].label}` : undefined}
        footer={
          selected ? (
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Fermer
            </Button>
          ) : null
        }
      >
        {selected ? (
          <DetailGrid
            items={[
              ['Opérateur', selected.tenant],
              ['Santé', STATUS_META[selected.statut].label],
              ['Utilisateurs actifs', String(selected.usersActifs)],
              ['CA du mois', selected.ca + ' FCFA'],
              ['Dernière activité', selected.derniereActivite],
              ['Disponibilité API', selected.statut === 'ok' ? '99,9 %' : '95,2 %'],
              ['Dernier incident', selected.statut === 'ok' ? 'Aucun' : 'J−3 · latence p95 dégradée'],
            ]}
          />
        ) : null}
      </Modal>

      {/* Session de support */}
      <Modal
        open={sessionOpen}
        onClose={() => setSessionOpen(false)}
        title="Ouvrir une session de support"
        description="Accès temporaire à l'environnement d'un opérateur (traçabilité complète)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setSessionOpen(false)}>
              Annuler
            </Button>
            <Button
              onClick={() => {
                setSessionSent(true);
                setTimeout(() => setSessionOpen(false), 1200);
              }}
            >
              Ouvrir la session
            </Button>
          </>
        }
      >
        {sessionSent ? (
          <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
            Session de support ouverte (SPT-2026-008) — expirera dans 30 minutes.
          </p>
        ) : (
          <p className="text-sm text-slate-600">
            Choisissez un opérateur et confirmez — chaque action de la session est journalisée dans
            l&apos;audit (migration 0017).
          </p>
        )}
      </Modal>
    </div>
  );
}
