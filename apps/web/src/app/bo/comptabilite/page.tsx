// Comptabilité (SC-BO-24 → 31 — US-O-14 → 23) : journal et saisie manuelle,
// contre-passation, balance / grand livre / états / FEC, rapprochement bancaire,
// clôtures, immobilisations et provisions, branchés sur /api/v1/accounting.
// « Explorer la démo » garde un aperçu statique étiqueté.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { AssetsTab } from '../../../components/comptabilite/AssetsTab';
import { BankTab } from '../../../components/comptabilite/BankTab';
import { ClosingTab } from '../../../components/comptabilite/ClosingTab';
import { fmt } from '../../../components/comptabilite/common';
import { JournalTab } from '../../../components/comptabilite/JournalTab';
import { ProvisionsTab } from '../../../components/comptabilite/ProvisionsTab';
import { ReportsTab } from '../../../components/comptabilite/ReportsTab';
import { Card, DataTable, PageHeader, StatStrip, Tabs, type Column } from '../../../components/ui';
import { fetchBalance, type ApiBalance, type ApiBalanceRow } from '../../../lib/accounting';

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
    credit: 6_450_000,
    soldeDebiteur: 0,
    soldeCrediteur: 6_450_000,
  },
];

const demoColumns: Column<ApiBalanceRow>[] = [
  {
    key: 'code',
    header: 'Compte',
    render: r => <span className="font-mono text-sm">{r.code}</span>,
  },
  { key: 'label', header: 'Libellé', render: r => r.label },
  { key: 'debit', header: 'Débit', align: 'right', render: r => fmt(r.debit) },
  { key: 'credit', header: 'Crédit', align: 'right', render: r => fmt(r.credit) },
];

export default function ComptabilitePage() {
  const { isDemo, permissions } = useSession();
  const can = (action: string) =>
    permissions.some(p => p.module === 'comptabilite' && p.action === action);
  const canCreate = can('creer');
  const canModify = can('modifier');
  const canExport = can('exporter');

  const [balance, setBalance] = useState<ApiBalance | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (isDemo) return;
    void fetchBalance()
      .then(b => {
        setBalance(b);
        setLoadError(false);
      })
      .catch(() => setLoadError(true));
  }, [isDemo, refreshKey]);

  const changed = () => setRefreshKey(k => k + 1);

  if (isDemo) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Comptabilité"
          description="Aperçu de démonstration — les écrans réels (saisie, rapprochement, clôtures) sont disponibles avec un compte."
        />
        <Card title="Balance générale — démo">
          <DataTable columns={demoColumns} data={DEMO_BALANCE} rowKey={r => r.code} />
        </Card>
      </div>
    );
  }

  const balanced = balance?.balanced ?? true;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Comptabilité"
        description="Journal, saisie, états financiers, rapprochement bancaire, clôtures, immobilisations et provisions."
      />
      <StatStrip
        ariaLabel="Indicateurs comptables"
        items={[
          {
            label: 'Total débit',
            value: balance ? balance.totalDebit.toLocaleString('fr-FR') : '—',
            unit: 'FCFA',
          },
          {
            label: 'Total crédit',
            value: balance ? balance.totalCredit.toLocaleString('fr-FR') : '—',
            unit: 'FCFA',
          },
          {
            label: 'Balance',
            value: loadError ? 'Indisponible' : balanced ? 'Équilibrée' : 'Déséquilibrée',
            tone: balanced && !loadError ? 'default' : 'alert',
          },
          { label: 'Comptes mouvementés', value: balance ? String(balance.accounts.length) : '—' },
        ]}
      />
      <Tabs
        ariaLabel="Comptabilité"
        tabs={[
          {
            id: 'journal',
            label: 'Journal',
            content: <JournalTab canCreate={canCreate} canModify={canModify} onChanged={changed} />,
          },
          {
            id: 'etats',
            label: 'États et grand livre',
            content: <ReportsTab canExport={canExport} refreshKey={refreshKey} />,
          },
          {
            id: 'banque',
            label: 'Banque',
            content: <BankTab canCreate={canCreate} canModify={canModify} />,
          },
          {
            id: 'clotures',
            label: 'Clôtures',
            content: <ClosingTab canModify={canModify} onChanged={changed} />,
          },
          {
            id: 'immobilisations',
            label: 'Immobilisations',
            content: <AssetsTab canCreate={canCreate} canModify={canModify} onChanged={changed} />,
          },
          {
            id: 'provisions',
            label: 'Provisions',
            content: <ProvisionsTab canModify={canModify} onChanged={changed} />,
          },
        ]}
      />
    </div>
  );
}
