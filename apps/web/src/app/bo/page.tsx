'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';

import { useSession } from '../../components/auth/AuthGate';
import {
  ColumnBars,
  KpiTile,
  MiniBars,
  TrendChart,
  type TrendSeries,
} from '../../components/dashboard/trend';
import { Meter, Skeleton, StackedBar } from '../../components/dashboard/widgets';
import { DEMO_STRUCTURES, getScopeStructure } from '../../components/layout/ScopeSelector';
import {
  Avatar,
  Button,
  Card,
  DataTable,
  FactRow,
  LinkButton,
  PageHeader,
  Tabs,
} from '../../components/ui';
import { fetchJournal, type ApiJournalEntry } from '../../lib/accounting';
import { ApiError } from '../../lib/api';
import { fetchArrears } from '../../lib/collections';
import { fetchApplications } from '../../lib/credits';
import { fetchProspects } from '../../lib/kyc';
import { fetchConsolidated, fetchKpis, fetchSeries, type ApiSeries } from '../../lib/reporting';
import { fetchStructures } from '../../lib/structures';

const fmtNumber = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const fmt = (n: number): string => `${fmtNumber.format(n)} FCFA`;
const fmtPercent = (n: number): string =>
  `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(n)} %`;
const MONTHS = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
];

interface StructureLine {
  name: string;
  encours: number;
  savings: number;
  cashFlowMonth: number;
}

interface ActivityItem {
  who: string;
  action: string;
  time: string;
}

interface LiveData {
  encours: number;
  epargne: number;
  epargneBloquee: number;
  decaisseMois: number;
  pretsActifs: number;
  mobilisation: number;
  clientsActifs: number;
  prospects: number;
  conversion: number;
  kycAValider: number;
  comite: number;
  relances: number;
  /** Dossiers en impayé par ancienneté : 1–30 j, 31–60 j, plus de 60 j. */
  arrearsBuckets: [number, number, number];
  series: ApiSeries | null;
  structures: StructureLine[];
  recent: ActivityItem[];
}

// Données de démonstration (« Explorer la démo ») : fictives, signalées comme telles.
const SCOPE_DEMO: Record<
  string,
  { encours: number; epargne: number; decaisse: number; clients: number; prospects: number }
> = {
  'demo-siege': {
    encours: 3_650_000,
    epargne: 2_180_000,
    decaisse: 820_000,
    clients: 412,
    prospects: 58,
  },
  'demo-dakar': {
    encours: 1_520_000,
    epargne: 980_000,
    decaisse: 340_000,
    clients: 168,
    prospects: 21,
  },
  'demo-pikine': {
    encours: 1_180_000,
    epargne: 640_000,
    decaisse: 260_000,
    clients: 131,
    prospects: 17,
  },
  'demo-thies': {
    encours: 950_000,
    epargne: 560_000,
    decaisse: 220_000,
    clients: 113,
    prospects: 20,
  },
};

const DEMO_STRUCTURES_LINES: StructureLine[] = [
  { name: 'Agence Dakar', encours: 1_520_000, savings: 980_000, cashFlowMonth: 340_000 },
  { name: 'Agence Pikine', encours: 1_180_000, savings: 640_000, cashFlowMonth: 260_000 },
  { name: 'Agence Thiès', encours: 950_000, savings: 560_000, cashFlowMonth: 220_000 },
];

const DEMO_RECENT: ActivityItem[] = [
  { who: 'Awa Diop', action: 'KYC validé — passage en client', time: 'il y a 8 min' },
  { who: 'Oumar Sarr', action: 'Remboursement encaissé · 45 000 FCFA', time: 'il y a 26 min' },
];

/** Série de démonstration sur 12 mois, sans trou. */
function demoSeries(): ApiSeries {
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (11 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
  });
  return {
    hasHistory: true,
    months: months.map((month, i) => ({
      month,
      decaisse: 300_000 + i * 45_000 + (i % 3) * 20_000,
      rembourse: 220_000 + i * 38_000 + (i % 4) * 15_000,
      epargneNette: 120_000 + i * 22_000 - (i % 5) * 9_000,
    })),
  };
}
const DEMO_SERIES = demoSeries();

const DOT = {
  danger: 'bg-danger',
  warning: 'bg-warning',
  info: 'bg-info',
  neutral: 'bg-faint',
} as const;

const pct = (part: number, total: number): number => (total > 0 ? (part / total) * 100 : 0);

/** Variation en pourcentage entre les deux derniers mois d'une série ; null si indéfinie. */
function monthDelta(values: number[]): number | null {
  if (values.length < 2) return null;
  const prev = values[values.length - 2];
  const last = values[values.length - 1];
  if (prev === 0) return null;
  return ((last - prev) / Math.abs(prev)) * 100;
}

function monthLabel(month: string): string {
  const m = Number(month.slice(5, 7)) - 1;
  return `${MONTHS[m] ?? ''} ${month.slice(2, 4)}`;
}

function greeting(date: Date): string {
  return date.getHours() >= 18 ? 'Bonsoir' : 'Bonjour';
}

function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      aria-hidden
      className={`size-4 ${spinning ? 'animate-spin' : ''}`}
      viewBox="0 0 20 20"
      fill="currentColor"
    >
      <path
        fillRule="evenodd"
        d="M15.31 5.3a7 7 0 0 0-11.9 3.2.75.75 0 1 1-1.46-.35A8.5 8.5 0 0 1 16.5 4.7V3.25a.75.75 0 0 1 1.5 0v4a.75.75 0 0 1-.75.75h-4a.75.75 0 0 1 0-1.5h2.06ZM4.69 14.7a7 7 0 0 0 11.9-3.2.75.75 0 1 1 1.46.35A8.5 8.5 0 0 1 3.5 15.3v1.45a.75.75 0 0 1-1.5 0v-4a.75.75 0 0 1 .75-.75h4a.75.75 0 0 1 0 1.5H4.69Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

async function fetchLive(): Promise<{ live: LiveData; scopeName: string | null }> {
  const [k, c, arrears, prospects, apps, journal, structures, series] = await Promise.all([
    fetchKpis(),
    fetchConsolidated(),
    fetchArrears(),
    fetchProspects(),
    fetchApplications(),
    fetchJournal(),
    fetchStructures(),
    fetchSeries().catch(() => null),
  ]);
  const p =
    (k.portfolio as { encours?: number; activeLoans?: number; disbursedMonth?: number }) ?? {};
  const s = (k.savings as { balance?: number; blocked?: number; mobilizationRate?: number }) ?? {};
  const cl = (k.clients as { active?: number; prospects?: number; conversionRate?: number }) ?? {};
  const buckets: [number, number, number] = [0, 0, 0];
  for (const a of arrears) {
    if (a.daysOverdue <= 30) buckets[0] += 1;
    else if (a.daysOverdue <= 60) buckets[1] += 1;
    else buckets[2] += 1;
  }
  const live: LiveData = {
    encours: p.encours ?? 0,
    epargne: s.balance ?? 0,
    epargneBloquee: s.blocked ?? 0,
    decaisseMois: p.disbursedMonth ?? 0,
    pretsActifs: p.activeLoans ?? 0,
    mobilisation: s.mobilizationRate ?? 0,
    clientsActifs: cl.active ?? 0,
    prospects: cl.prospects ?? 0,
    conversion: cl.conversionRate ?? 0,
    kycAValider: prospects.filter(x => x.kycStatus === 'a_valider').length,
    comite: apps.filter(a => a.status === 'en_comite').length,
    relances: arrears.filter(a => a.nextAction !== null).length,
    arrearsBuckets: buckets,
    series,
    structures: c.byStructure.map(l => ({
      name: l.name,
      encours: l.encours,
      savings: l.savings,
      cashFlowMonth: l.cashFlowMonth,
    })),
    recent: (journal.entries ?? []).slice(0, 6).map((e: ApiJournalEntry) => ({
      who: e.journal,
      action: `Écriture ${e.entryNo} · ${e.sourceType ?? '—'}`,
      time: new Date(e.entryDate).toLocaleDateString('fr-FR'),
    })),
  };
  const hit = structures.find(st => st.id === getScopeStructure());
  return { live, scopeName: hit?.name ?? null };
}

export default function DashboardPage() {
  const { isDemo, user } = useSession();
  const [scopeId] = useState<string>(() => getScopeStructure() ?? 'all');
  const [scopeName, setScopeName] = useState<string | null>(() => {
    const demo = DEMO_STRUCTURES.find(s => s.id === getScopeStructure());
    return demo?.name ?? null;
  });
  const [live, setLive] = useState<LiveData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [tab, setTab] = useState('apercu');

  useEffect(() => {
    if (isDemo) return;
    let mounted = true;
    void (async () => {
      try {
        const r = await fetchLive();
        if (!mounted) return;
        setLive(r.live);
        setScopeName(r.scopeName);
        setError(null);
        setUpdatedAt(new Date());
      } catch (err) {
        if (!mounted) return;
        setError(err instanceof ApiError ? err.message : 'Indicateurs indisponibles.');
      }
    })();
    return () => {
      mounted = false;
    };
  }, [isDemo]);

  const refresh = () => {
    setRefreshing(true);
    void (async () => {
      try {
        const r = await fetchLive();
        setLive(r.live);
        setScopeName(r.scopeName);
        setError(null);
        setUpdatedAt(new Date());
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Indicateurs indisponibles.');
      } finally {
        setRefreshing(false);
      }
    })();
  };

  const demo = SCOPE_DEMO[scopeId] ?? SCOPE_DEMO['demo-siege'];
  const loading = !isDemo && live === null && error === null;

  const encours = live?.encours ?? (isDemo ? demo.encours : 0);
  const epargne = live?.epargne ?? (isDemo ? demo.epargne : 0);
  const clientsActifs = live?.clientsActifs ?? (isDemo ? demo.clients : 0);
  const prospects = live?.prospects ?? (isDemo ? demo.prospects : 0);
  const mobilisation =
    live?.mobilisation ?? (isDemo ? pct(demo.epargne, demo.epargne + demo.encours) : 0);
  const buckets = live?.arrearsBuckets ?? (isDemo ? [9, 4, 2] : [0, 0, 0]);
  const impayes = buckets[0] + buckets[1] + buckets[2];
  const series = live ? live.series : isDemo ? DEMO_SERIES : null;
  const hasHistory = series?.hasHistory ?? false;
  const months = series?.months ?? [];
  const labels = months.map(m => monthLabel(m.month));

  const decSeries = months.map(m => m.decaisse);
  const remSeries = months.map(m => m.rembourse);
  const savSeries = months.map(m => m.epargneNette);
  const lastDec = decSeries[decSeries.length - 1] ?? 0;
  const lastRem = remSeries[remSeries.length - 1] ?? 0;
  const lastSav = savSeries[savSeries.length - 1] ?? 0;

  const structures = live?.structures ?? (isDemo ? DEMO_STRUCTURES_LINES : []);
  const totalStructures = structures.reduce((sum, x) => sum + x.encours + x.savings, 0);
  const shareOf = (x: StructureLine): number =>
    totalStructures > 0 ? ((x.encours + x.savings) / totalStructures) * 100 : 0;
  const topStruct =
    structures.length > 0
      ? [...structures].sort((a, b) => b.encours + b.savings - (a.encours + a.savings))[0]
      : null;
  const recent = live?.recent ?? (isDemo ? DEMO_RECENT : []);
  const toProcess = [
    {
      label: 'Validations KYC en attente',
      count: live?.kycAValider ?? (isDemo ? 4 : 0),
      tone: 'danger' as const,
      href: '/bo/prospects',
    },
    {
      label: 'Demandes au comité',
      count: live?.comite ?? (isDemo ? 2 : 0),
      tone: 'warning' as const,
      href: '/bo/demandes',
    },
    {
      label: 'Impayés de plus de 30 jours',
      count: buckets[1] + buckets[2],
      tone: 'danger' as const,
      href: '/bo/recouvrement',
    },
    {
      label: 'Relances planifiées',
      count: live?.relances ?? (isDemo ? 12 : 0),
      tone: 'neutral' as const,
      href: '/bo/recouvrement',
    },
  ];
  const urgent = toProcess.filter(i => i.tone === 'danger' && i.count > 0).length;

  const now = new Date();
  const firstName = user?.name.split(' ')[0] ?? '';
  const dateLabel = now.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const source = isDemo ? 'démonstration' : live ? 'données réelles' : '';
  const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

  const trendSeries: TrendSeries[] = [
    { label: 'Décaissements', values: decSeries, color: 'chart-1', area: true },
    { label: 'Remboursements', values: remSeries, color: 'chart-2' },
  ];

  // Le contenu de chaque onglet attend les données réelles (squelette) ou la démo.
  const withData = (node: ReactNode): ReactNode =>
    loading ? (
      <div className="space-y-4" aria-busy="true" aria-label="Chargement des indicateurs">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    ) : (
      node
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${greeting(now)}${firstName ? `, ${firstName}` : ''}`}
        large
        description={
          <>
            <span className="first-letter:uppercase">{dateLabel}</span>
            {' · '}
            {scopeName ?? 'Toutes les agences'}
            {source ? ` · ${source}` : ''}
            {urgent > 0 ? ` · ${urgent} ${plural(urgent, 'point urgent', 'points urgents')}` : ''}
          </>
        }
        actions={
          <>
            {!isDemo ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={refresh}
                disabled={refreshing}
                aria-label="Actualiser les indicateurs"
                icon={<RefreshIcon spinning={refreshing} />}
              >
                <span className="text-muted hidden sm:inline">
                  {updatedAt
                    ? `Mis à jour à ${updatedAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
                    : 'Actualiser'}
                </span>
              </Button>
            ) : null}
            <LinkButton href="/bo/reporting" variant="secondary" size="sm">
              Reporting détaillé
            </LinkButton>
            <LinkButton href="/bo/demandes" size="sm">
              Nouvelle demande
            </LinkButton>
          </>
        }
      />

      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium"
        >
          <span>{error}</span>
          <button type="button" onClick={refresh} className="underline underline-offset-2">
            Réessayer
          </button>
        </p>
      ) : null}

      <Tabs
        ariaLabel="Sections du tableau de bord"
        activeId={tab}
        onChange={setTab}
        tabs={[
          {
            id: 'apercu',
            label: 'Vue d’ensemble',
            content: withData(
              <div className="space-y-4 lg:space-y-6">
                {/* Ligne 1 — trois indicateurs : un sombre (principal), deux clairs */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
                  <div className="bg-side-bg text-side-fg flex flex-col justify-between gap-5 rounded-xl p-5 sm:p-6">
                    <div>
                      <p className="text-side-muted text-sm">Portefeuille en cours</p>
                      <p className="font-display tabular mt-2 text-3xl font-semibold tracking-tight">
                        {fmtNumber.format(encours)}
                        <span className="text-side-muted ml-1.5 text-base font-medium">FCFA</span>
                      </p>
                      <p className="text-side-muted mt-1 text-xs">
                        {live
                          ? `${live.pretsActifs} ${plural(live.pretsActifs, 'prêt actif', 'prêts actifs')}`
                          : 'Données de démonstration'}
                      </p>
                    </div>
                    <MiniBars values={decSeries} tone="chart-1" />
                  </div>
                  <div className="border-hairline bg-surface flex flex-col justify-between gap-5 rounded-xl border p-5 sm:p-6">
                    <div>
                      <p className="text-muted text-sm">Taux de mobilisation</p>
                      <p className="font-display tabular text-ink mt-2 text-3xl font-semibold tracking-tight">
                        {fmtPercent(mobilisation)}
                      </p>
                      <p className="text-muted mt-1 text-xs">
                        Épargne rapportée à l’épargne et l’encours
                      </p>
                    </div>
                    <MiniBars values={savSeries} tone="chart-2" />
                  </div>
                  <div className="border-hairline bg-surface flex flex-col justify-between gap-5 rounded-xl border p-5 sm:p-6">
                    <div>
                      <p className="text-muted text-sm">Clients actifs</p>
                      <p className="font-display tabular text-ink mt-2 text-3xl font-semibold tracking-tight">
                        {fmtNumber.format(clientsActifs)}
                      </p>
                      <p className="text-muted mt-1 text-xs">
                        {`${fmtNumber.format(prospects)} ${plural(prospects, 'prospect', 'prospects')} en cours`}
                      </p>
                    </div>
                    <MiniBars values={remSeries} tone="chart-1" />
                  </div>
                </div>

                {/* Ligne 2 — décaissements sur 12 mois et carte d'accent pâle */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
                  <Card
                    title="Décaissements"
                    subtitle="12 derniers mois"
                    className="lg:col-span-2"
                    actions={
                      <span className="border-border text-muted rounded-full border px-3 py-1 text-xs">
                        12 mois
                      </span>
                    }
                    padded
                  >
                    <ColumnBars
                      labels={labels}
                      values={decSeries}
                      ariaLabel="Décaissements mensuels sur 12 mois"
                      hasHistory={hasHistory}
                      highlightLabel={`${fmtNumber.format(lastDec)} FCFA`}
                    />
                  </Card>
                  <div className="bg-hero-mint text-hero-mint-ink flex flex-col justify-between gap-6 rounded-xl p-5 sm:p-6">
                    <div>
                      <p className="text-sm opacity-70">Encours total</p>
                      <p className="font-display tabular mt-2 text-4xl font-semibold tracking-tight">
                        {fmtNumber.format(encours)}
                        <span className="ml-2 text-base font-medium opacity-70">FCFA</span>
                      </p>
                      {monthDelta(decSeries) !== null ? (
                        <p className="mt-2 text-sm">
                          <span className="font-semibold">
                            {`${(monthDelta(decSeries) ?? 0) >= 0 ? '▲ +' : '▼ '}${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(monthDelta(decSeries) ?? 0)} %`}
                          </span>{' '}
                          <span className="opacity-70">décaissements vs mois précédent</span>
                        </p>
                      ) : null}
                    </div>
                    <ul className="space-y-4">
                      <li className="flex items-center gap-3">
                        <span className="grid size-10 place-items-center rounded-full bg-white/60 text-sm font-semibold dark:bg-black/30">
                          C
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium">Crédit</p>
                          <p className="tabular text-sm opacity-70">{fmt(encours)}</p>
                        </div>
                      </li>
                      <li className="flex items-center gap-3">
                        <span className="grid size-10 place-items-center rounded-full bg-white/60 text-sm font-semibold dark:bg-black/30">
                          É
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium">Épargne</p>
                          <p className="tabular text-sm opacity-70">{fmt(epargne)}</p>
                        </div>
                      </li>
                    </ul>
                  </div>
                </div>

                {/* Ligne 3 — encours par agence et répartition */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
                  <Card
                    title="Encours par agence"
                    subtitle="Encours, épargne et flux du mois"
                    className="lg:col-span-2"
                    padded={false}
                  >
                    <DataTable
                      columns={[
                        {
                          key: 'agence',
                          header: 'Agence',
                          render: r => <span className="font-medium">{r.name}</span>,
                        },
                        {
                          key: 'encours',
                          header: 'Encours',
                          align: 'right',
                          render: r => fmt(r.encours),
                        },
                        {
                          key: 'epargne',
                          header: 'Épargne',
                          align: 'right',
                          render: r => fmt(r.savings),
                        },
                        {
                          key: 'flux',
                          header: 'Flux du mois',
                          align: 'right',
                          render: r => fmt(r.cashFlowMonth),
                        },
                        {
                          key: 'part',
                          header: 'Part',
                          render: r => {
                            const share = shareOf(r);
                            return (
                              <span className="flex items-center gap-2">
                                <span className="bg-subtle h-1.5 w-20 overflow-hidden rounded-full">
                                  <span
                                    className="bg-chart-1 block h-full rounded-full"
                                    style={{ width: `${share}%` }}
                                  />
                                </span>
                                <span className="tabular text-xs">{Math.round(share)} %</span>
                              </span>
                            );
                          },
                        },
                      ]}
                      data={structures}
                      rowKey={r => r.name}
                      emptyMessage="Aucune agence pour le moment."
                    />
                  </Card>
                  <div className="bg-side-bg text-side-fg flex flex-col gap-5 rounded-xl p-5 sm:p-6">
                    <div>
                      <p className="text-side-muted text-sm">Agence principale</p>
                      <p className="font-display mt-2 text-2xl font-semibold tracking-tight">
                        {topStruct ? topStruct.name : '—'}
                      </p>
                      <p className="font-display tabular text-chart-1 mt-1 text-4xl font-semibold">
                        {topStruct ? `${Math.round(shareOf(topStruct))} %` : '—'}
                      </p>
                      <p className="text-side-muted mt-1 text-xs">
                        du portefeuille et de l’épargne
                      </p>
                    </div>
                    <ul className="space-y-3">
                      {structures
                        .filter(s => s !== topStruct)
                        .map(s => (
                          <li key={s.name} className="flex items-center gap-3 text-sm">
                            <span className="min-w-0 flex-1 truncate">{s.name}</span>
                            <span className="tabular text-side-muted">
                              {Math.round(shareOf(s))} %
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>
                </div>

                {/* Ligne 4 — à traiter et activité récente */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
                  <Card title="À traiter" padded={false}>
                    <ul className="divide-hairline divide-y">
                      {toProcess.map(item => (
                        <li key={item.label}>
                          <Link
                            href={item.href}
                            className="hover:bg-subtle flex min-h-11 items-center gap-3 px-4 py-2.5 transition-colors sm:px-5"
                          >
                            <span
                              aria-hidden
                              className={`size-2 shrink-0 rounded-full ${DOT[item.tone]}`}
                            />
                            <span className="text-ink min-w-0 flex-1 text-sm">{item.label}</span>
                            <span
                              className={`tabular text-sm font-semibold ${item.count === 0 ? 'text-faint' : 'text-ink'}`}
                            >
                              {item.count}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </Card>
                  <Card
                    title="Activité récente"
                    subtitle={live ? 'Dernières écritures comptables' : undefined}
                    className="lg:col-span-2"
                    padded={false}
                  >
                    {recent.length === 0 ? (
                      <p className="text-muted px-4 py-6 text-sm sm:px-5">
                        Aucune écriture pour le moment.
                      </p>
                    ) : (
                      <ol className="px-4 py-2 sm:px-5">
                        {recent.map((item, i) => (
                          <li key={`${item.who}-${i}`} className="flex items-center gap-3 py-2.5">
                            <Avatar name={item.who} size="sm" />
                            <p className="text-ink min-w-0 flex-1 truncate text-sm">
                              <span className="font-medium">{item.who}</span>
                              <span className="text-muted"> · {item.action}</span>
                            </p>
                            <span className="text-muted hidden shrink-0 text-xs sm:inline">
                              {item.time}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </Card>
                </div>
              </div>
            ),
          },
          {
            id: 'credit',
            label: 'Crédit',
            content: withData(
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <KpiTile
                    label="Décaissé ce mois"
                    value={`${fmtNumber.format(lastDec)} FCFA`}
                    spark={decSeries}
                    deltaPct={monthDelta(decSeries)}
                  />
                  <KpiTile
                    label="Remboursé ce mois"
                    value={`${fmtNumber.format(lastRem)} FCFA`}
                    spark={remSeries}
                    sparkColor="chart-2"
                    deltaPct={monthDelta(remSeries)}
                  />
                  <KpiTile
                    label="Prêts actifs"
                    value={String(live?.pretsActifs ?? (isDemo ? 214 : 0))}
                  />
                  <KpiTile
                    label="Dossiers au comité"
                    value={String(live?.comite ?? (isDemo ? 2 : 0))}
                    hint="À décider"
                  />
                </div>
                <Card title="Décaissements et remboursements" subtitle="12 derniers mois" padded>
                  <TrendChart
                    labels={labels}
                    series={trendSeries}
                    ariaLabel="Crédit : décaissements et remboursements sur 12 mois"
                    hasHistory={hasHistory}
                  />
                </Card>
                <div className="flex flex-wrap gap-2">
                  <LinkButton href="/bo/demandes" variant="secondary" size="sm">
                    Voir les demandes
                  </LinkButton>
                  <LinkButton href="/bo/credits" variant="secondary" size="sm">
                    Voir les contrats
                  </LinkButton>
                  <LinkButton href="/bo/remboursements" variant="secondary" size="sm">
                    Remboursements
                  </LinkButton>
                </div>
              </div>
            ),
          },
          {
            id: 'epargne',
            label: 'Épargne',
            content: withData(
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <KpiTile
                    label="Épargne collectée"
                    value={`${fmtNumber.format(epargne)} FCFA`}
                    spark={savSeries}
                    sparkColor="chart-2"
                    deltaPct={monthDelta(savSeries)}
                  />
                  <KpiTile
                    label="Dont bloquée"
                    value={`${fmtNumber.format(live?.epargneBloquee ?? 0)} FCFA`}
                  />
                  <KpiTile
                    label="Épargne nette ce mois"
                    value={`${fmtNumber.format(lastSav)} FCFA`}
                    deltaPct={monthDelta(savSeries)}
                  />
                  <KpiTile label="Clients actifs" value={fmtNumber.format(clientsActifs)} />
                </div>
                <Card
                  title="Épargne nette"
                  subtitle="Dépôts et intérêts moins retraits, par mois"
                  padded
                >
                  <TrendChart
                    labels={labels}
                    series={[
                      { label: 'Épargne nette', values: savSeries, color: 'chart-2', area: true },
                    ]}
                    ariaLabel="Épargne nette par mois sur 12 mois"
                    hasHistory={hasHistory}
                  />
                </Card>
                <Card
                  title="Mobilisation"
                  subtitle="Part de l'épargne dans l'épargne et l'encours"
                  padded
                >
                  <Meter
                    label="Taux de mobilisation"
                    value={fmtPercent(mobilisation)}
                    percent={mobilisation}
                    hint="Épargne collectée rapportée à l'épargne et à l'encours cumulés."
                  />
                </Card>
              </div>
            ),
          },
          {
            id: 'caisse',
            label: 'Caisse',
            content: withData(
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
                  <KpiTile label="Décaissé ce mois" value={`${fmtNumber.format(lastDec)} FCFA`} />
                  <KpiTile label="Remboursé ce mois" value={`${fmtNumber.format(lastRem)} FCFA`} />
                  <KpiTile
                    label="Flux net du mois"
                    value={`${fmtNumber.format(lastRem - lastDec)} FCFA`}
                    deltaPct={monthDelta(remSeries)}
                    deltaLabel="remboursements vs mois précédent"
                  />
                </div>
                <Card
                  title="Écritures récentes"
                  subtitle="Ce qui a été comptabilisé"
                  padded={false}
                >
                  {recent.length === 0 ? (
                    <p className="text-muted px-4 py-6 text-sm sm:px-5">
                      Aucune écriture pour le moment.
                    </p>
                  ) : (
                    <ul className="divide-hairline divide-y">
                      {recent.map((item, i) => (
                        <li key={`${item.who}-${i}`} className="px-4 py-3 sm:px-5">
                          <FactRow label={item.who}>{item.time}</FactRow>
                          <p className="text-muted text-xs">{item.action}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
                <LinkButton href="/bo/caisse" variant="secondary" size="sm">
                  Ouvrir la caisse
                </LinkButton>
              </div>
            ),
          },
          {
            id: 'recouvrement',
            label: 'Recouvrement',
            content: withData(
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <KpiTile
                    label="Impayés de 1 à 30 jours"
                    value={String(buckets[0])}
                    hint="Relance d'usage"
                  />
                  <KpiTile
                    label="Impayés de 31 à 60 jours"
                    value={String(buckets[1])}
                    hint="Relance renforcée"
                  />
                  <KpiTile
                    label="Impayés de plus de 60 jours"
                    value={String(buckets[2])}
                    hint="Contentieux à étudier"
                  />
                </div>
                <Card
                  title="Répartition par ancienneté"
                  subtitle={`${impayes} dossier${impayes > 1 ? 's' : ''} en impayé`}
                  padded
                >
                  <StackedBar
                    a={buckets[0]}
                    b={buckets[1] + buckets[2]}
                    max={Math.max(1, impayes)}
                    label={`${buckets[0]} dossiers de 1 à 30 jours, ${buckets[1] + buckets[2]} au-delà de 30 jours`}
                  />
                  <p className="text-muted mt-3 text-xs">
                    {impayes === 0
                      ? 'Aucun impayé à traiter.'
                      : `${buckets[1] + buckets[2]} dossiers au-delà de 30 jours.`}
                  </p>
                </Card>
                <LinkButton href="/bo/recouvrement" variant="secondary" size="sm">
                  Ouvrir le recouvrement
                </LinkButton>
              </div>
            ),
          },
        ]}
      />

      {/* Ventilation par agence : vue détaillée, sur la vue d'ensemble uniquement. */}
      {structures.length > 0 && tab === 'apercu' ? (
        <Card title="Encours et épargne par agence" subtitle="Vue détaillée" padded>
          <ul className="space-y-5">
            {structures.map(l => {
              const total = l.encours + l.savings;
              const max = Math.max(1, ...structures.map(x => x.encours + x.savings));
              return (
                <li key={l.name}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-ink min-w-0 truncate font-medium">{l.name}</span>
                    <span className="tabular text-ink shrink-0">{fmt(total)}</span>
                  </div>
                  <div className="mt-2">
                    <StackedBar
                      a={l.encours}
                      b={l.savings}
                      max={max}
                      label={`${l.name} : encours ${fmt(l.encours)}, épargne ${fmt(l.savings)}`}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
