// Remboursements (SC-BO-22 — Sprint 7-8) : encaissements récents branchés sur
// /api/v1/repayments (remboursements.lire). Démo en repli.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { RepaymentActions } from '../../../components/credits/RepaymentActions';
import { Badge, Card, DataTable, PageHeader, StatCard, type Column } from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { fetchRepayments, type ApiRepayment } from '../../../lib/repayments';

interface RepaymentRow {
  id: string;
  contractNo: string;
  montant: number;
  channel: string;
  interetsRetard: number;
  date: string;
}

const DEMO_REPAYMENTS: RepaymentRow[] = [
  {
    id: 'R-1',
    contractNo: 'CT-2026-001',
    montant: 120_000,
    channel: 'guichet',
    interetsRetard: 0,
    date: '15/08/2026',
  },
  {
    id: 'R-2',
    contractNo: 'CT-2026-002',
    montant: 145_000,
    channel: 'mobile_money',
    interetsRetard: 0,
    date: '14/08/2026',
  },
  {
    id: 'R-3',
    contractNo: 'CT-2026-003',
    montant: 60_000,
    channel: 'guichet',
    interetsRetard: 2_400,
    date: '13/08/2026',
  },
];

const CHANNEL_LABEL: Record<string, string> = {
  guichet: 'Guichet',
  mobile_money: 'Mobile money',
  carte: 'Carte',
  virement: 'Virement',
  hors_ligne: 'Hors ligne',
};

function fmt(n: number): string {
  return n.toLocaleString('fr-FR') + ' FCFA';
}

export default function RemboursementsPage() {
  const { isDemo } = useSession();
  const [repayments, setRepayments] = useState<RepaymentRow[]>(DEMO_REPAYMENTS);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const list: ApiRepayment[] = await fetchRepayments();
        setRepayments(
          list.map(r => ({
            id: r.id,
            contractNo: r.contractNo ?? r.contractId.slice(0, 8),
            montant: r.amount,
            channel: r.channel,
            interetsRetard: r.lateInterest,
            date: new Date(r.createdAt).toLocaleDateString('fr-FR'),
          }))
        );
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : 'Impossible de charger les remboursements.'
        );
      }
    })();
  }, [isDemo, reloadKey]);

  const columns: Column<RepaymentRow>[] = [
    {
      key: 'contractNo',
      header: 'Contrat',
      render: row => <span className="font-medium">{row.contractNo}</span>,
    },
    { key: 'montant', header: 'Montant', align: 'right', render: row => fmt(row.montant) },
    { key: 'channel', header: 'Canal', render: row => CHANNEL_LABEL[row.channel] ?? row.channel },
    {
      key: 'interetsRetard',
      header: 'Intérêts de retard',
      align: 'right',
      render: row =>
        row.interetsRetard > 0 ? <Badge tone="warning">{fmt(row.interetsRetard)}</Badge> : '—',
    },
    { key: 'date', header: 'Date', render: row => row.date },
  ];

  const total = repayments.reduce((s, r) => s + r.montant, 0);
  const retard = repayments.filter(r => r.interetsRetard > 0).length;
  const canaux = new Map<string, number>();
  for (const r of repayments) {
    canaux.set(r.channel, (canaux.get(r.channel) ?? 0) + 1);
  }
  const canalPrincipal = [...canaux.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Crédits"
        title="Remboursements"
        description="Encaissements de crédit — imputation sur les échéances (US-C-29 → 36)."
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
          label="Remboursements"
          value={String(repayments.length)}
          hint={liveLoaded ? 'API' : 'démo'}
          tone="brand"
        />
        <StatCard label="Total encaissé" value={fmt(total)} tone="success" />
        <StatCard label="Avec intérêts de retard" value={String(retard)} tone="warning" />
        <StatCard
          label="Canal principal"
          value={
            isDemo
              ? 'Guichet · Mobile money'
              : canalPrincipal
                ? (CHANNEL_LABEL[canalPrincipal] ?? canalPrincipal)
                : '—'
          }
          hint={
            isDemo
              ? 'répartition des canaux'
              : canalPrincipal
                ? 'canal le plus utilisé'
                : 'aucun encaissement'
          }
          tone="neutral"
        />
      </div>

      {!isDemo ? <RepaymentActions onDone={() => setReloadKey(k => k + 1)} /> : null}

      <Card title="Encaissements récents" subtitle={liveLoaded ? 'Données API' : 'Démonstration'}>
        <DataTable
          columns={columns}
          data={repayments}
          rowKey={r => r.id}
          emptyMessage="Aucun remboursement — les encaissements apparaissent ici après enregistrement."
        />
      </Card>
    </div>
  );
}
