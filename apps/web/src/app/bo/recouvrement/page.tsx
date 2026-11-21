// Recouvrement (SC-BO-32 — US-O-24/25/26/27/30/31) : file des impayés (filtres, scan à la
// demande, relances), contentieux, rééchelonnements, radiations à double validation et
// fin de cycle. Branché sur /api/v1/collections/* ; la démo ne sert qu'à « Explorer la démo ».
'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { CyclePanel } from '../../../components/recouvrement/CyclePanel';
import { LitigationPanel } from '../../../components/recouvrement/LitigationPanel';
import { RelanceModal } from '../../../components/recouvrement/RelanceModal';
import { ReschedulingPanel } from '../../../components/recouvrement/ReschedulingPanel';
import {
  AGE_FILTERS,
  ErrorNote,
  InfoNote,
  errorMessage,
  formatDate,
  formatFcfa,
} from '../../../components/recouvrement/shared';
import { WriteOffPanel } from '../../../components/recouvrement/WriteOffPanel';
import {
  Badge,
  Button,
  Card,
  DataTable,
  PageHeader,
  Select,
  StatStrip,
  Tabs,
  type Column,
} from '../../../components/ui';
import {
  ACTION_LABELS,
  fetchArrears,
  scanArrearsApi,
  type ApiArrear,
  type CollectionActionType,
} from '../../../lib/collections';

const DEMO_ARREARS: ApiArrear[] = [
  {
    arrearId: 'A-1',
    installmentId: null,
    contractId: 'C-1',
    dueDate: '2026-05-01',
    daysOverdue: 15,
    status: 'sous_surveillance',
    nextAction: 'visite',
    nextActionDue: null,
    collectionScore: 55,
    contractNo: 'CR-0001',
    clientName: 'Awa Ndiaye',
    structureName: 'Agence Dakar',
    amountDue: 116_600,
  },
  {
    arrearId: 'A-2',
    installmentId: null,
    contractId: 'C-2',
    dueDate: '2026-05-08',
    daysOverdue: 8,
    status: 'sous_surveillance',
    nextAction: 'lettre',
    nextActionDue: null,
    collectionScore: 70,
    contractNo: 'CR-0002',
    clientName: 'Moussa Fall',
    structureName: 'Agence Thiès',
    amountDue: 45_000,
  },
];

const STATUS_META: Record<
  string,
  { label: string; tone: 'warning' | 'danger' | 'neutral' | 'success' }
> = {
  sous_surveillance: { label: 'Sous surveillance', tone: 'warning' },
  douteuse: { label: 'Douteuse', tone: 'danger' },
  compromise: { label: 'Compromise', tone: 'danger' },
  contentieux: { label: 'Contentieux', tone: 'danger' },
  radie: { label: 'Radié', tone: 'neutral' },
  regularise: { label: 'Régularisé', tone: 'success' },
};

export default function RecouvrementPage() {
  const { isDemo, permissions } = useSession();
  const canExecute = permissions.some(p => p.module === 'recouvrement' && p.action === 'executer');

  const [arrears, setArrears] = useState<ApiArrear[]>(isDemo ? DEMO_ARREARS : []);
  const [age, setAge] = useState('all');
  const [structureId, setStructureId] = useState('');
  const [structures, setStructures] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(!isDemo);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [relance, setRelance] = useState<ApiArrear | null>(null);

  const load = useCallback(async () => {
    if (isDemo) return;
    const f = AGE_FILTERS.find(a => a.value === age);
    try {
      const list = await fetchArrears({
        minDays: f?.min,
        maxDays: f?.max,
        structureId: structureId || undefined,
      });
      setArrears(list);
      // Les agences proposées viennent de la file non filtrée par agence.
      setStructures(prev => {
        const map = new Map(prev.map(s => [s.id, s.name]));
        for (const a of list)
          if (a.structureId && a.structureName) map.set(a.structureId, a.structureName);
        return [...map].map(([id, name]) => ({ id, name }));
      });
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Impossible de charger les impayés.'));
    } finally {
      setLoading(false);
    }
  }, [isDemo, age, structureId]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function scan(): Promise<void> {
    setScanning(true);
    setError(null);
    setInfo(null);
    try {
      const res = await scanArrearsApi();
      setInfo(
        `Scan terminé : ${res.stats.created} nouveau(x), ${res.stats.updated} mis à jour, ${res.stats.regularised} régularisé(s).`
      );
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Le scan a échoué.'));
    } finally {
      setScanning(false);
    }
  }

  const contracts = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of arrears) {
      map.set(a.contractId, `${a.contractNo ?? a.contractId.slice(0, 8)} · ${a.clientName ?? '—'}`);
    }
    return [...map].map(([id, label]) => ({ id, label }));
  }, [arrears]);

  const clients = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of arrears) if (a.clientId) map.set(a.clientId, a.clientName ?? a.clientId);
    return [...map].map(([id, label]) => ({ id, label }));
  }, [arrears]);

  const columns: Column<ApiArrear>[] = [
    {
      key: 'client',
      header: 'Client',
      render: r => (
        <span>
          <span className="text-ink font-medium">{r.clientName ?? '—'}</span>
          <span className="text-muted block text-xs">{r.contractNo ?? r.arrearId.slice(0, 8)}</span>
        </span>
      ),
    },
    { key: 'structure', header: 'Agence', render: r => r.structureName ?? '—' },
    { key: 'daysOverdue', header: 'Ancienneté', render: r => `J+${r.daysOverdue}` },
    { key: 'amount', header: 'Montant dû', align: 'right', render: r => formatFcfa(r.amountDue) },
    {
      key: 'status',
      header: 'Statut',
      render: r => {
        const m = STATUS_META[r.status] ?? STATUS_META.sous_surveillance;
        return <Badge tone={m.tone}>{m.label}</Badge>;
      },
    },
    {
      key: 'next',
      header: 'Prochaine action',
      render: r =>
        r.nextAction
          ? `${ACTION_LABELS[r.nextAction as CollectionActionType] ?? r.nextAction} · ${formatDate(r.nextActionDue)}`
          : '—',
    },
    {
      key: 'score',
      header: 'Score',
      align: 'right',
      render: r => {
        const s = r.collectionScore ?? 0;
        return <Badge tone={s >= 60 ? 'success' : s >= 35 ? 'warning' : 'danger'}>{s}</Badge>;
      },
    },
    {
      key: 'actions',
      header: '',
      render: r => (
        <Button size="sm" variant="secondary" onClick={() => setRelance(r)} disabled={isDemo}>
          Relancer
        </Button>
      ),
    },
  ];

  const total = arrears.reduce((s, a) => s + (a.amountDue ?? 0), 0);
  const douteux = arrears.filter(a => a.status === 'douteuse' || a.status === 'compromise').length;

  const queue = (
    <Card
      title="File des impayés"
      subtitle={isDemo ? 'Démonstration' : 'Mise à jour chaque nuit et à la demande'}
      actions={
        canExecute && !isDemo ? (
          <Button size="sm" onClick={() => void scan()} isLoading={scanning}>
            Lancer un scan
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <ErrorNote message={error} />
        <InfoNote message={info} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Ancienneté"
            options={AGE_FILTERS.map(a => ({ value: a.value, label: a.label }))}
            value={age}
            onChange={e => setAge(e.target.value)}
          />
          <Select
            label="Agence"
            placeholder="Toutes les agences"
            options={structures.map(s => ({ value: s.id, label: s.name }))}
            value={structureId}
            onChange={e => setStructureId(e.target.value)}
          />
        </div>
        <DataTable
          columns={columns}
          data={arrears}
          rowKey={r => r.arrearId}
          loading={loading}
          emptyMessage="Aucun impayé — tous les comptes sont à jour."
        />
      </div>
    </Card>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Recouvrement"
        title="Recouvrement"
        description="Impayés, relances, contentieux, rééchelonnements et radiations."
      />
      <StatStrip
        ariaLabel="Indicateurs du recouvrement"
        items={[
          { label: 'Impayés', value: String(arrears.length) },
          { label: 'Montant dû', value: formatFcfa(total) },
          {
            label: 'Douteux ou compromis',
            value: String(douteux),
            tone: douteux > 0 ? 'alert' : 'default',
          },
          {
            label: 'Score moyen',
            value:
              arrears.length > 0
                ? String(
                    Math.round(
                      arrears.reduce((s, a) => s + (a.collectionScore ?? 0), 0) / arrears.length
                    )
                  )
                : '—',
          },
        ]}
      />

      {isDemo ? (
        queue
      ) : (
        <Tabs
          ariaLabel="Sections du recouvrement"
          tabs={[
            { id: 'impayes', label: 'Impayés', badge: String(arrears.length), content: queue },
            {
              id: 'contentieux',
              label: 'Contentieux',
              content: <LitigationPanel contracts={contracts} canExecute={canExecute} />,
            },
            {
              id: 'reechelonnements',
              label: 'Rééchelonnements',
              content: <ReschedulingPanel contracts={contracts} canExecute={canExecute} />,
            },
            {
              id: 'radiations',
              label: 'Radiations',
              content: <WriteOffPanel contracts={contracts} canExecute={canExecute} />,
            },
            {
              id: 'fin-de-cycle',
              label: 'Fin de cycle',
              content: (
                <CyclePanel contracts={contracts} clients={clients} canExecute={canExecute} />
              ),
            },
          ]}
        />
      )}

      <RelanceModal
        arrear={relance}
        canExecute={canExecute}
        onClose={() => setRelance(null)}
        onDone={() => {
          setRelance(null);
          void load();
        }}
      />
    </div>
  );
}
