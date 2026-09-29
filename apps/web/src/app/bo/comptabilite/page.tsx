// Comptabilité (SC-BO-24 → 27 — US-O-14 → 18) : balance générale et journal
// des écritures branchés sur /api/v1/accounting (comptabilite.lire). Les
// clôtures de fin de période restent en démo (étiqueté).
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import {
  Badge,
  Card,
  DataTable,
  PageHeader,
  StatCard,
  Tabs,
  type Column,
} from '../../../components/ui';
import {
  fetchBalance,
  fetchJournal,
  type ApiBalanceRow,
  type ApiJournalEntry,
} from '../../../lib/accounting';
import { ApiError } from '../../../lib/api';

const DEMO_JOURNAL: ApiJournalEntry[] = [
  {
    id: 'EC-1',
    journal: 'Caisse',
    entryNo: 'EC-caisse-20260812-0001',
    entryDate: '2026-08-12',
    sourceType: 'repayment',
    status: 'validee',
    totalDebit: 120_000,
    totalCredit: 0,
  },
  {
    id: 'EC-2',
    journal: 'Banque',
    entryNo: 'EC-banque-20260811-0001',
    entryDate: '2026-08-11',
    sourceType: 'depot_banque',
    status: 'validee',
    totalDebit: 0,
    totalCredit: 600_000,
  },
];

const DEMO_BALANCE: ApiBalanceRow[] = [
  {
    code: '411000',
    label: 'Clients — crédits en cours',
    type: 'actif',
    debit: 3_650_000,
    credit: 0,
    soldeDebiteur: 3_650_000,
    soldeCrediteur: 0,
  },
  {
    code: '521000',
    label: 'Banques',
    type: 'actif',
    debit: 2_800_000,
    credit: 0,
    soldeDebiteur: 2_800_000,
    soldeCrediteur: 0,
  },
  {
    code: '164000',
    label: 'Emprunts',
    type: 'passif',
    debit: 0,
    credit: 4_500_000,
    soldeDebiteur: 0,
    soldeCrediteur: 4_500_000,
  },
];

function fmt(n: number): string {
  return n.toLocaleString('fr-FR') + ' FCFA';
}

export default function ComptabilitePage() {
  const { isDemo } = useSession();
  const [balance, setBalance] = useState<{
    accounts: ApiBalanceRow[];
    totalDebit: number;
    totalCredit: number;
    balanced: boolean;
  } | null>(null);
  const [journal, setJournal] = useState<ApiJournalEntry[]>(isDemo ? DEMO_JOURNAL : []);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const b = await fetchBalance();
        const j = await fetchJournal();
        setBalance(b);
        setJournal(
          (j.entries ?? []).map(e => ({
            ...e,
            totalDebit: Number((e as unknown as { totalDebit?: unknown }).totalDebit ?? 0),
            totalCredit: Number((e as unknown as { totalCredit?: unknown }).totalCredit ?? 0),
          }))
        );
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger la comptabilité.');
      }
    })();
  }, [isDemo]);

  const balanced = balance?.balanced ?? true;
  const totalDebit =
    balance?.totalDebit ?? (isDemo ? DEMO_BALANCE.reduce((s, r) => s + r.debit, 0) : 0);
  const totalCredit =
    balance?.totalCredit ?? (isDemo ? DEMO_BALANCE.reduce((s, r) => s + r.credit, 0) : 0);

  const balanceColumns: Column<ApiBalanceRow>[] = [
    {
      key: 'code',
      header: 'Compte',
      render: row => <span className="font-mono text-sm">{row.code}</span>,
    },
    { key: 'label', header: 'Libellé', render: row => row.label },
    { key: 'type', header: 'Type', render: row => row.type },
    { key: 'debit', header: 'Débit', align: 'right', render: row => fmt(row.debit) },
    { key: 'credit', header: 'Crédit', align: 'right', render: row => fmt(row.credit) },
    {
      key: 'soldeDebiteur',
      header: 'Solde débiteur',
      align: 'right',
      render: row => (row.soldeDebiteur > 0 ? fmt(row.soldeDebiteur) : '—'),
    },
    {
      key: 'soldeCrediteur',
      header: 'Solde créditeur',
      align: 'right',
      render: row => (row.soldeCrediteur > 0 ? fmt(row.soldeCrediteur) : '—'),
    },
  ];

  const journalColumns: Column<ApiJournalEntry>[] = [
    {
      key: 'entryNo',
      header: 'Pièce',
      render: row => <span className="font-mono text-sm">{row.entryNo}</span>,
    },
    {
      key: 'entryDate',
      header: 'Date',
      render: row => new Date(row.entryDate).toLocaleDateString('fr-FR'),
    },
    { key: 'journal', header: 'Journal', render: row => row.journal },
    { key: 'sourceType', header: 'Source', render: row => row.sourceType ?? '—' },
    { key: 'totalDebit', header: 'Débit', align: 'right', render: row => fmt(row.totalDebit ?? 0) },
    {
      key: 'totalCredit',
      header: 'Crédit',
      align: 'right',
      render: row => fmt(row.totalCredit ?? 0),
    },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={row.status === 'validee' ? 'success' : 'warning'}>{row.status}</Badge>
      ),
    },
  ];

  const journalEntries = journal.length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Finances"
        title="Comptabilité"
        description="Balance générale, journal des écritures et clôtures (US-O-14 → 23)."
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
          label="Écritures"
          value={String(journalEntries)}
          hint={liveLoaded ? 'API' : 'démo'}
          tone="brand"
        />
        <StatCard label="Total débit" value={fmt(totalDebit)} tone="neutral" />
        <StatCard label="Total crédit" value={fmt(totalCredit)} tone="neutral" />
        <StatCard
          label="Balance"
          value={balanced ? 'Équilibrée' : 'Déséquilibrée'}
          tone={balanced ? 'success' : 'danger'}
        />
      </div>

      <Tabs
        ariaLabel="Comptabilité"
        tabs={[
          {
            id: 'balance',
            label: 'Balance',
            content: (
              <Card
                title="Balance générale"
                subtitle={liveLoaded ? 'Données API' : 'Démonstration'}
              >
                {balanced ? (
                  <p className="mb-3 text-sm font-medium text-emerald-600">Balance équilibrée</p>
                ) : (
                  <p
                    role="alert"
                    className="border-danger/20 bg-danger-bg text-danger mb-3 rounded-xl border px-3 py-2 text-sm font-medium"
                  >
                    Balance déséquilibrée — écart : {fmt(Math.abs(totalDebit - totalCredit))}
                  </p>
                )}
                <DataTable
                  columns={balanceColumns}
                  data={balance?.accounts ?? (isDemo ? DEMO_BALANCE : [])}
                  rowKey={r => r.code}
                  emptyMessage="Aucune écriture — la balance est vide et équilibrée."
                />
              </Card>
            ),
          },
          {
            id: 'journal',
            label: 'Journal',
            content: (
              <Card
                title="Journal des écritures"
                subtitle={liveLoaded ? 'Données API' : 'Démonstration'}
              >
                <DataTable
                  columns={journalColumns}
                  data={journal}
                  rowKey={r => r.id}
                  emptyMessage="Aucune écriture comptable."
                />
              </Card>
            ),
          },
          {
            id: 'clotures',
            label: 'Clôtures',
            content: (
              <Card
                title={isDemo ? 'Clôtures de fin de période — démo' : 'Clôtures de fin de période'}
              >
                {isDemo ? (
                  <>
                    <p className="text-sm text-slate-400">
                      Clôture du mois d&apos;août 2026 — arrêté des comptes, provisions et report à
                      nouveau (démonstration).
                    </p>
                    <div className="mt-4 space-y-3 text-sm">
                      <div className="flex justify-between rounded-xl bg-slate-900 px-4 py-3">
                        <span className="text-slate-400">Dernière clôture</span>
                        <span className="font-medium text-slate-200">31/07/2026 · approuvée</span>
                      </div>
                      <div className="flex justify-between rounded-xl bg-slate-900 px-4 py-3">
                        <span className="text-slate-400">Période ouverte</span>
                        <span className="font-medium text-slate-200">août 2026</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-slate-400">
                    Les clôtures de fin de période ne sont pas exposées par l&apos;API du
                    back-office.
                  </p>
                )}
              </Card>
            ),
          },
        ]}
      />
    </div>
  );
}
