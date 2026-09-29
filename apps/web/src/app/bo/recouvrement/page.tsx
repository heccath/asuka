// Recouvrement (SC-BO-32 — US-O-24/25) : file des impayés avec ancienneté,
// plan d'action et score — branché sur /api/v1/collections/arrears
// (recouvrement.lire). Démo en repli.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { Badge, Card, DataTable, PageHeader, StatCard, type Column } from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { fetchArrears, type ApiArrear } from '../../../lib/collections';

interface Arrear {
  id: string;
  daysOverdue: number;
  montant: number;
  prochaineAction: string;
  echeanceAction: string;
  score: number;
  statut: string;
}

const DEMO_ARREARS: Arrear[] = [
  {
    id: 'A-1',
    daysOverdue: 15,
    montant: 116_600,
    prochaineAction: 'Visite terrain',
    echeanceAction: 'Aujourd’hui',
    score: 55,
    statut: 'sous_surveillance',
  },
  {
    id: 'A-2',
    daysOverdue: 8,
    montant: 45_000,
    prochaineAction: 'Relance SMS',
    echeanceAction: 'Demain',
    score: 70,
    statut: 'sous_surveillance',
  },
  {
    id: 'A-3',
    daysOverdue: 45,
    montant: 320_000,
    prochaineAction: 'Mise en demeure',
    echeanceAction: 'J+3',
    score: 25,
    statut: 'contentieux',
  },
];

const STATUS_META: Record<
  string,
  { label: string; tone: 'warning' | 'danger' | 'neutral' | 'success' }
> = {
  sous_surveillance: { label: 'Sous surveillance', tone: 'warning' },
  contentieux: { label: 'Contentieux', tone: 'danger' },
  radie: { label: 'Radié', tone: 'neutral' },
  regularise: { label: 'Régularisé', tone: 'success' },
};

function anciennete(days: number): string {
  return `J+${days}`;
}

export default function RecouvrementPage() {
  const { isDemo } = useSession();
  const [arrears, setArrears] = useState<Arrear[]>(DEMO_ARREARS);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const list: ApiArrear[] = await fetchArrears();
        setArrears(
          list.map(a => ({
            id: a.arrearId,
            daysOverdue: a.daysOverdue,
            montant: 0,
            prochaineAction: a.nextAction ?? '—',
            echeanceAction: a.nextActionDue
              ? new Date(a.nextActionDue).toLocaleDateString('fr-FR')
              : '—',
            score: a.collectionScore ?? 0,
            statut: a.status,
          }))
        );
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les impayés.');
      }
    })();
  }, [isDemo]);

  const columns: Column<Arrear>[] = [
    {
      key: 'id',
      header: 'Arriéré',
      render: row => <span className="font-medium text-slate-200">{row.id.slice(0, 8)}</span>,
    },
    { key: 'daysOverdue', header: 'Ancienneté', render: row => anciennete(row.daysOverdue) },
    {
      key: 'statut',
      header: 'Statut',
      render: row => (
        <Badge tone={(STATUS_META[row.statut] ?? STATUS_META.sous_surveillance).tone}>
          {(STATUS_META[row.statut] ?? STATUS_META.sous_surveillance).label}
        </Badge>
      ),
    },
    { key: 'prochaineAction', header: 'Prochaine action', render: row => row.prochaineAction },
    { key: 'echeanceAction', header: 'Échéance action', render: row => row.echeanceAction },
    {
      key: 'score',
      header: 'Score',
      align: 'right',
      render: row => (
        <Badge tone={row.score >= 60 ? 'success' : row.score >= 35 ? 'warning' : 'danger'}>
          {row.score}
        </Badge>
      ),
    },
  ];

  const contentieux = arrears.filter(a => a.statut === 'contentieux').length;
  const surveillance = arrears.filter(a => a.statut === 'sous_surveillance').length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Recouvrement"
        title="Recouvrement"
        description="File des impayés — ancienneté, plan d'action et score (US-O-24/25)."
      />

      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Arriérés"
          value={String(arrears.length)}
          hint={liveLoaded ? 'API' : 'démo'}
          tone="brand"
        />
        <StatCard label="Sous surveillance" value={String(surveillance)} tone="warning" />
        <StatCard label="Contentieux" value={String(contentieux)} tone="danger" />
        <StatCard
          label="Score moyen"
          value={
            arrears.length > 0
              ? String(Math.round(arrears.reduce((s, a) => s + a.score, 0) / arrears.length))
              : '—'
          }
          tone="neutral"
        />
      </div>

      <Card title="File des impayés" subtitle={liveLoaded ? 'Données API' : 'Démonstration'}>
        <DataTable
          columns={columns}
          data={arrears}
          rowKey={r => r.id}
          emptyMessage="Aucun impayé — tous les comptes sont à jour."
        />
      </Card>
    </div>
  );
}
