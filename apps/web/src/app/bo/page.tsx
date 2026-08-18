'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { DonutChart } from '../../components/dashboard/Charts';
import { Avatar, Card, StatCard } from '../../components/ui';
import { useSession } from '../../components/auth/AuthGate';
import { DEMO_STRUCTURES, getScopeStructure } from '../../components/layout/ScopeSelector';
import { ApiError } from '../../lib/api';
import { fetchApplications } from '../../lib/credits';
import { fetchArrears } from '../../lib/collections';
import { fetchJournal, type ApiJournalEntry } from '../../lib/accounting';
import { fetchProspects } from '../../lib/kyc';
import { fetchConsolidated, fetchKpis } from '../../lib/reporting';
import { fetchStructures } from '../../lib/structures';

const fmt = (n: number): string =>
  new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'XOF',
    maximumFractionDigits: 0,
  }).format(n);

function WalletIcon() {
  return (
    <svg aria-hidden className="size-4.5" viewBox="0 0 20 20" fill="currentColor">
      <path d="M2.5 5.5A2.5 2.5 0 0 1 5 3h8.5a1 1 0 0 1 1 1v1h.5A2.5 2.5 0 0 1 17.5 7.5v7A2.5 2.5 0 0 1 15 17H5a2.5 2.5 0 0 1-2.5-2.5v-9Zm13.5 3H10.5a1.5 1.5 0 0 0 0 3H16v-.5a.5.5 0 0 0-.5-.5h-5a1 1 0 1 1 0-2h5.5v-.5Z" />
    </svg>
  );
}

function SavingsIcon() {
  return (
    <svg aria-hidden className="size-4.5" viewBox="0 0 20 20" fill="currentColor">
      <path d="M10 2a6 6 0 0 0-6 6v6a2 2 0 0 0 2 2h1v-1h2v1h2v-1h2v1h1a2 2 0 0 0 2-2V8a6 6 0 0 0-6-6Zm-2.5 8a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0ZM10 3.5a4.5 4.5 0 0 1 4.5 4.5v.75h-9V8A4.5 4.5 0 0 1 10 3.5Z" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg aria-hidden className="size-4.5" viewBox="0 0 20 20" fill="currentColor">
      <path
        fillRule="evenodd"
        d="M8.5 3.2a1.7 1.7 0 0 1 3 0l6.4 11.9a1.7 1.7 0 0 1-1.5 2.6H3.6a1.7 1.7 0 0 1-1.5-2.6L8.5 3.2ZM10 7a.8.8 0 0 0-.8.9l.3 3.3a.5.5 0 0 0 1 0l.3-3.3A.8.8 0 0 0 10 7Zm0 6.6a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function PercentIcon() {
  return (
    <svg aria-hidden className="size-4.5" viewBox="0 0 20 20" fill="currentColor">
      <path
        fillRule="evenodd"
        d="M6.6 3.2a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8ZM5 6.6a1.6 1.6 0 1 1 3.2 0A1.6 1.6 0 0 1 5 6.6Zm8.4-2.8a.9.9 0 0 1 1.2.4l-6.6 11a.9.9 0 1 1-1.6-.9l6.6-11a.9.9 0 0 1 .4-.5Zm1.6 6.4a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8Zm-1.8 3.4a1.8 1.8 0 1 1 3.6 0 1.8 1.8 0 0 1-3.6 0Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

const TO_PROCESS_DEMO: { label: string; count: number; tone: 'danger' | 'warning' | 'info' | 'neutral' }[] = [
  { label: 'Validations KYC en attente', count: 4, tone: 'danger' },
  { label: 'Demandes au comité', count: 2, tone: 'warning' },
  { label: 'Clôtures de caisse à valider', count: 1, tone: 'info' },
  { label: 'Relances J+1 programmées', count: 12, tone: 'neutral' },
];

const RECENT_DEMO: { who: string; action: string; time: string }[] = [
  { who: 'Awa Diop', action: 'KYC validé — passage en client', time: 'il y a 8 min' },
  { who: 'Oumar Sarr', action: 'Remboursement encaissé · 45 000 FCFA', time: 'il y a 26 min' },
];

const TONE_CLASSES: Record<string, string> = {
  danger: 'bg-danger-bg text-danger',
  warning: 'bg-warning-bg text-warning',
  info: 'bg-info-bg text-info',
  neutral: 'bg-slate-100 text-slate-600',
};

function ToneBadge({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]}`}>
      {children}
    </span>
  );
}

// KPIs de repli (mode démo — « Explorer la démo ») par agence (S4.2).
const SCOPE_KPIS: Record<string, { portefeuille: number; epargne: number; impayes: number; taux: string }> = {
  'demo-siege': { portefeuille: 3_650_000, epargne: 2_180_000, impayes: 450_000, taux: '96,4 %' },
  'demo-dakar': { portefeuille: 1_520_000, epargne: 980_000, impayes: 210_000, taux: '95,1 %' },
  'demo-pikine': { portefeuille: 1_180_000, epargne: 640_000, impayes: 130_000, taux: '97,2 %' },
  'demo-thies': { portefeuille: 950_000, epargne: 560_000, impayes: 110_000, taux: '96,8 %' },
};

interface LiveData {
  encours: number;
  epargne: number;
  impayes30: number;
  kycAValider: number;
  comite: number;
  relances: number;
  structures: { name: string; encours: number; savings: number; cashFlowMonth: number }[];
  recent: { who: string; action: string; time: string }[];
}

export default function DashboardPage() {
  const { isDemo } = useSession();
  const [scopeId] = useState<string>(() => getScopeStructure() ?? 'all');
  const [scopeName, setScopeName] = useState<string | null>(() => {
    const demo = DEMO_STRUCTURES.find(s => s.id === getScopeStructure());
    return demo?.name ?? null;
  });
  const [live, setLive] = useState<LiveData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    (async () => {
      try {
        const [k, c, arrears, prospects, apps, journal, structures] = await Promise.all([
          fetchKpis(),
          fetchConsolidated(),
          fetchArrears(),
          fetchProspects(),
          fetchApplications(),
          fetchJournal(),
          fetchStructures(),
        ]);
        const p = (k.portfolio as { encours?: number }) ?? {};
        const s = (k.savings as { balance?: number }) ?? {};
        setLive({
          encours: p.encours ?? 0,
          epargne: s.balance ?? 0,
          impayes30: arrears.filter(a => a.daysOverdue > 30).length,
          kycAValider: prospects.filter(p => p.kycStatus === 'a_valider').length,
          comite: apps.filter(a => a.status === 'en_comite').length,
          relances: arrears.filter(a => a.nextAction !== null).length,
          structures: c.lines.map(l => ({
            name: l.name,
            encours: l.encours,
            savings: l.savings,
            cashFlowMonth: l.cashFlowMonth,
          })),
          recent: (journal.entries ?? []).slice(0, 5).map((e: ApiJournalEntry) => ({
            who: e.journal,
            action: `Écriture ${e.entryNo} · ${e.sourceType ?? '—'}`,
            time: new Date(e.entryDate).toLocaleDateString('fr-FR'),
          })),
        });
        const hit = structures.find(st => st.id === getScopeStructure());
        setScopeName(hit?.name ?? null);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Indicateurs indisponibles.');
      }
    })();
  }, [isDemo]);

  const scopeResolved = scopeId !== 'all' && scopeName === null && !isDemo && live !== null;
  const kpisDemo = SCOPE_KPIS[scopeId] ?? SCOPE_KPIS['demo-siege'];

  const portefeuille = live?.encours ?? (isDemo ? kpisDemo.portefeuille : 0);
  const epargne = live?.epargne ?? (isDemo ? kpisDemo.epargne : 0);
  const impayes = live?.impayes30 ?? (isDemo ? Math.round(kpisDemo.impayes / 100000) : 0);
  const kycCount = live?.kycAValider ?? 0;

  const structuresChart = (live?.structures ?? []).filter(l => l.encours > 0 || l.savings > 0).map(l => ({
    label: l.name,
    value: l.encours + l.savings,
    colorClass: 'fill-primary-600',
  }));

  const toProcess = live
    ? [
        { label: 'Validations KYC en attente', count: live.kycAValider, tone: 'danger' as const },
        { label: 'Demandes au comité', count: live.comite, tone: 'warning' as const },
        { label: 'Impayés > 30 j à relancer', count: live.impayes30, tone: 'danger' as const },
        { label: 'Relances planifiées', count: live.relances, tone: 'neutral' as const },
      ]
    : TO_PROCESS_DEMO;

  const recent = live?.recent ?? RECENT_DEMO;

  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
            Back-office · Tableau de bord
          </p>
          <h1 className="font-display mt-1.5 text-3xl font-semibold tracking-tight text-slate-900">
            Tableau de bord
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Vue : {scopeName ?? 'Toutes les agences'}
            {isDemo ? ' — mode démonstration.' : live ? ' — données réelles.' : ''}
          </p>
          {scopeResolved ? <p className="mt-1 text-xs text-slate-400">Périmètre : agence sélectionnée.</p> : null}
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/bo/reporting"
            className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
          >
            Reporting détaillé
          </a>
          <a
            href="/bo/demandes"
            className="bg-primary-600 text-white hover:bg-primary-700 inline-flex h-10 items-center justify-center rounded-xl px-4 text-sm font-medium shadow-sm transition-colors"
          >
            Nouvelle demande
          </a>
        </div>
      </section>

      {error ? (
        <p role="alert" className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium">
          {error}
        </p>
      ) : null}

      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Indicateurs clés"
      >
        <StatCard
          label="Portefeuille en cours"
          value={fmt(portefeuille)}
          hint={live ? 'encours réel' : isDemo ? 'démo' : '…'}
          tone="brand"
          icon={<WalletIcon />}
        />
        <StatCard
          label="Épargne collectée"
          value={fmt(epargne)}
          hint={live ? 'soldes actifs' : isDemo ? 'démo' : '…'}
          tone="success"
          icon={<SavingsIcon />}
        />
        <StatCard
          label="Impayés > 30 j"
          value={String(impayes)}
          hint="à relancer"
          tone="danger"
          icon={<AlertIcon />}
        />
        <StatCard
          label="KYC à valider"
          value={String(kycCount)}
          hint={live ? 'file prospects' : isDemo ? 'démo' : '…'}
          tone="neutral"
          icon={<PercentIcon />}
        />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card
          title="Encours & épargne par structure"
          subtitle={live ? 'données réelles' : 'démonstration'}
          className="lg:col-span-2"
        >
          {live && live.structures.length === 0 ? (
            <p className="text-sm text-slate-500">Aucune structure — créez votre première agence.</p>
          ) : structuresChart.length === 0 && isDemo ? (
            <p className="text-sm text-slate-500">Démonstration sans structure.</p>
          ) : (
            <ul className="space-y-3">
              {(live?.structures ?? []).map(l => {
                const total = l.encours + l.savings;
                const max = Math.max(1, ...(live?.structures ?? []).map(x => x.encours + x.savings));
                return (
                  <li key={l.name} className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-800">{l.name}</span>
                      <span className="tabular text-slate-600">{fmt(total)}</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100">
                      <div className="h-2 rounded-full bg-primary-600" style={{ width: `${(total / max) * 100}%` }} />
                    </div>
                    <p className="text-xs text-slate-400">
                      Encours {fmt(l.encours)} · épargne {fmt(l.savings)} · flux du mois {fmt(l.cashFlowMonth)}
                    </p>
                  </li>
                );
              })}
              {isDemo ? (
                <li className="text-sm text-slate-500">Démonstration : structure fictive.</li>
              ) : null}
            </ul>
          )}
        </Card>
        <Card
          title="Composition du portefeuille"
          subtitle={live ? 'par structure' : 'démonstration'}
        >
          {structuresChart.length > 0 ? (
            <DonutChart
              data={structuresChart}
              totalLabel="Encours + épargne"
              ariaLabel="Composition du portefeuille par structure"
            />
          ) : (
            <p className="text-sm text-slate-500">
              {live ? 'Aucune donnée — portefeuille vide.' : 'Démonstration.'}
            </p>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="À traiter" subtitle={live ? 'files réelles' : 'démonstration'} className="lg:col-span-2">
          <ul className="divide-y divide-slate-100">
            {toProcess.map(item => (
              <li key={item.label} className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5">
                <span className="text-[13px] text-slate-700">{item.label}</span>
                <ToneBadge tone={item.tone}>{item.count}</ToneBadge>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Actions rapides" subtitle="Les entrées les plus fréquentes">
          <ul className="space-y-1">
            {[
              ['/bo/prospects', 'Nouveau prospect'],
              ['/bo/demandes', 'Demande de crédit'],
              ['/bo/caisse', 'Opération de caisse'],
              ['/bo/recouvrement', 'File des impayés'],
            ].map(([href, label]) => (
              <li key={href}>
                <a
                  href={href}
                  className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <span aria-hidden className="bg-primary-100 text-primary-700 size-1.5 rounded-full" />
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Activité récente" subtitle={live ? 'dernières écritures comptables' : 'démonstration'}>
        <ul className="divide-y divide-slate-100">
          {recent.length === 0 ? (
            <li className="py-4 text-sm text-slate-500">
              {live ? 'Aucune écriture pour le moment.' : 'Démonstration.'}
            </li>
          ) : (
            recent.map((item, i) => (
              <li key={`${item.who}-${i}`} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5">
                <Avatar name={item.who} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] text-slate-800">
                    <span className="font-medium">{item.who}</span> — {item.action}
                  </p>
                </div>
                <span className="shrink-0 text-xs text-slate-400">{item.time}</span>
              </li>
            ))
          )}
        </ul>
      </Card>
    </div>
  );
}
