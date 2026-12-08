// Reporting (SC-BO-34 — US-O-33) : KPIs portefeuille branchés sur
// /api/v1/reporting/kpis (reporting.lire). Les rapports consolidés /
// réglementaires restent en démo (étiqueté).
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { ComplianceReportsPanel } from '../../../components/reporting/ComplianceReportsPanel';
import { ScheduledReportsPanel } from '../../../components/reporting/ScheduledReportsPanel';
import { Card, DataTable, PageHeader, StatCard, Tabs, type Column } from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import {
  fetchConsolidated,
  fetchKpis,
  type ApiConsolidated,
  type ApiConsolidatedLine,
} from '../../../lib/reporting';

interface KpiRow {
  famille: string;
  indicateur: string;
  valeur: string;
  cible: string;
}

const DEMO_KPIS: KpiRow[] = [
  { famille: 'Portefeuille', indicateur: 'Encours', valeur: '48 750 000 FCFA', cible: '—' },
  { famille: 'Portefeuille', indicateur: 'Crédits actifs', valeur: '342', cible: '—' },
  { famille: 'Qualité', indicateur: 'PAR 30', valeur: '3,2 %', cible: '≤ 5 %' },
  { famille: 'Épargne', indicateur: 'Encours d’épargne', valeur: '21 300 000 FCFA', cible: '—' },
];

function fmt(n: number): string {
  return n.toLocaleString('fr-FR') + ' FCFA';
}

function pct(n: number): string {
  return n.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %';
}

export default function ReportingPage() {
  const { isDemo, permissions } = useSession();
  const can = (action: string): boolean =>
    isDemo || permissions.some(p => p.module === 'reporting' && p.action === action);
  const [consolidated, setConsolidated] = useState<ApiConsolidated | null>(null);
  const [consolidatedError, setConsolidatedError] = useState<string | null>(null);
  const [liveKpis, setKpis] = useState<KpiRow[]>([]);
  const kpis = isDemo ? DEMO_KPIS : liveKpis;
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asOf, setAsOf] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const k = await fetchKpis();
        const p =
          (k.portfolio as { encours?: number; activeLoans?: number; disbursedMonth?: number }) ??
          {};
        const s = (k.savings as { balance?: number; mobilizationRate?: number }) ?? {};
        const c =
          (k.clients as { active?: number; prospects?: number; conversionRate?: number }) ?? {};
        setKpis([
          {
            famille: 'Portefeuille',
            indicateur: 'Encours',
            valeur: fmt(p.encours ?? 0),
            cible: '—',
          },
          {
            famille: 'Portefeuille',
            indicateur: 'Crédits actifs',
            valeur: String(p.activeLoans ?? 0),
            cible: '—',
          },
          {
            famille: 'Portefeuille',
            indicateur: 'Décaissements (mois)',
            valeur: fmt(p.disbursedMonth ?? 0),
            cible: '—',
          },
          {
            famille: 'Épargne',
            indicateur: 'Encours d’épargne',
            valeur: fmt(s.balance ?? 0),
            cible: '—',
          },
          {
            famille: 'Épargne',
            indicateur: 'Taux de mobilisation',
            valeur: pct(s.mobilizationRate ?? 0),
            cible: '—',
          },
          {
            famille: 'Clients',
            indicateur: 'Clients actifs',
            valeur: String(c.active ?? 0),
            cible: '—',
          },
          {
            famille: 'Clients',
            indicateur: 'Prospects',
            valeur: String(c.prospects ?? 0),
            cible: '—',
          },
          {
            famille: 'Clients',
            indicateur: 'Taux de conversion',
            valeur: pct(c.conversionRate ?? 0),
            cible: '—',
          },
        ]);
        setAsOf(k.asOf ? new Date(k.asOf as string).toLocaleString('fr-FR') : null);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les indicateurs.');
      } finally {
        // Phase 9 (fin-F1/G3) : posé même en cas d'échec — sinon l'onglet
        // reste indéfiniment en état "chargement".
        setLiveLoaded(true);
      }
    })();
  }, [isDemo]);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        setConsolidated(await fetchConsolidated());
      } catch (err) {
        setConsolidatedError(
          err instanceof ApiError ? err.message : 'Rapport consolidé indisponible.'
        );
      }
    })();
  }, [isDemo]);

  const consolidatedColumns: Column<ApiConsolidatedLine>[] = [
    { key: 'name', header: 'Agence', render: r => <span className="font-medium">{r.name}</span> },
    { key: 'zone', header: 'Zone', render: r => r.zone ?? '—' },
    { key: 'encours', header: 'Encours', align: 'right', render: r => fmt(r.encours) },
    { key: 'savings', header: 'Épargne', align: 'right', render: r => fmt(r.savings) },
    {
      key: 'cashFlowMonth',
      header: 'Encaissements du mois',
      align: 'right',
      render: r => fmt(r.cashFlowMonth),
    },
  ];

  const kpiColumns: Column<KpiRow>[] = [
    { key: 'famille', header: 'Famille', render: row => row.famille },
    { key: 'indicateur', header: 'Indicateur', render: row => row.indicateur },
    {
      key: 'valeur',
      header: 'Valeur',
      align: 'right',
      render: row => <span className="tabular">{row.valeur}</span>,
    },
    { key: 'cible', header: 'Cible', render: row => row.cible },
  ];

  const encours = kpis.find(k => k.indicateur === 'Encours')?.valeur ?? '—';
  const actifs = kpis.find(k => k.indicateur === 'Crédits actifs')?.valeur ?? '—';
  const epargne = kpis.find(k => k.indicateur === 'Encours d’épargne')?.valeur ?? '—';
  const conversion = kpis.find(k => k.indicateur === 'Taux de conversion')?.valeur ?? '—';

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Finances"
        title="Reporting"
        description={`Indicateurs clés du portefeuille (US-O-33) — ${asOf ? `à jour au ${asOf}` : liveLoaded ? 'API' : 'démo'}.`}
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
        <StatCard label="Encours" value={encours} tone="brand" />
        <StatCard label="Crédits actifs" value={actifs} tone="success" />
        <StatCard label="Épargne" value={epargne} tone="neutral" />
        <StatCard label="Conversion prospects" value={conversion} tone="warning" />
      </div>

      <Tabs
        ariaLabel="Reporting"
        tabs={[
          {
            id: 'kpis',
            label: 'KPIs',
            content: (
              <Card
                title="Indicateurs clés"
                subtitle={liveLoaded ? 'Données API' : 'Démonstration'}
              >
                <DataTable
                  columns={kpiColumns}
                  data={kpis}
                  loading={!isDemo && !liveLoaded}
                  rowKey={r => r.famille + r.indicateur}
                />
              </Card>
            ),
          },
          {
            id: 'consolide',
            label: 'Consolidé',
            content: (
              <Card title="Rapport consolidé siège" subtitle="Ventilation par agence">
                {consolidatedError ? (
                  <p role="alert" className="text-danger text-sm">
                    {consolidatedError}
                  </p>
                ) : isDemo ? (
                  <p className="text-muted text-sm">Disponible avec une session réelle.</p>
                ) : (
                  <DataTable
                    columns={consolidatedColumns}
                    data={consolidated?.byStructure ?? []}
                    rowKey={r => r.structureId}
                    loading={consolidated === null}
                    emptyMessage="Aucune agence."
                  />
                )}
              </Card>
            ),
          },
          {
            id: 'reglementaire',
            label: 'Réglementaire et social',
            content: isDemo ? (
              <Card title="Rapports réglementaire et social">
                <p className="text-muted text-sm">Disponible avec une session réelle.</p>
              </Card>
            ) : can('lire') ? (
              <ComplianceReportsPanel />
            ) : null,
          },
          {
            id: 'programmes',
            label: 'Rapports programmés',
            content: isDemo ? (
              <Card title="Rapports programmés">
                <p className="text-muted text-sm">Disponible avec une session réelle.</p>
              </Card>
            ) : (
              <ScheduledReportsPanel canConfigure={can('configurer')} canExport={can('exporter')} />
            ),
          },
        ]}
      />
    </div>
  );
}
