'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { useSession } from '../../components/auth/AuthGate';
import { DEMO_STRUCTURES, getScopeStructure } from '../../components/layout/ScopeSelector';
import { Avatar, Card, LinkButton, PageHeader, StatStrip } from '../../components/ui';
import { fetchJournal, type ApiJournalEntry } from '../../lib/accounting';
import { ApiError } from '../../lib/api';
import { fetchArrears } from '../../lib/collections';
import { fetchApplications } from '../../lib/credits';
import { fetchProspects } from '../../lib/kyc';
import { fetchConsolidated, fetchKpis } from '../../lib/reporting';
import { fetchStructures } from '../../lib/structures';

const fmtNumber = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const fmt = (n: number): string => `${fmtNumber.format(n)} FCFA`;

type Tone = 'danger' | 'warning' | 'info' | 'neutral';

interface QueueItem {
  label: string;
  count: number;
  tone: Tone;
  href: string;
}

const TO_PROCESS_DEMO: QueueItem[] = [
  { label: 'Validations KYC en attente', count: 4, tone: 'danger', href: '/bo/prospects' },
  { label: 'Demandes au comité', count: 2, tone: 'warning', href: '/bo/demandes' },
  { label: 'Clôtures de caisse à valider', count: 1, tone: 'info', href: '/bo/caisse' },
  { label: 'Relances J+1 programmées', count: 12, tone: 'neutral', href: '/bo/recouvrement' },
];

const RECENT_DEMO: { who: string; action: string; time: string }[] = [
  { who: 'Awa Diop', action: 'KYC validé — passage en client', time: 'il y a 8 min' },
  { who: 'Oumar Sarr', action: 'Remboursement encaissé · 45 000 FCFA', time: 'il y a 26 min' },
];

// Pastille de priorité : la couleur n'est jamais seule (le nombre est toujours écrit).
const DOT_CLASSES: Record<Tone, string> = {
  danger: 'bg-danger',
  warning: 'bg-warning',
  info: 'bg-info',
  neutral: 'bg-faint',
};

// KPIs de repli (mode démo — « Explorer la démo ») par agence (S4.2).
const SCOPE_KPIS: Record<
  string,
  { portefeuille: number; epargne: number; impayes: number; taux: string }
> = {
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
    let mounted = true;
    void (async () => {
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
        if (!mounted) return;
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
        if (!mounted) return;
        setError(err instanceof ApiError ? err.message : 'Indicateurs indisponibles.');
      }
    })();
    return () => {
      mounted = false;
    };
  }, [isDemo]);

  const scopeResolved = scopeId !== 'all' && scopeName === null && !isDemo && live !== null;
  const kpisDemo = SCOPE_KPIS[scopeId] ?? SCOPE_KPIS['demo-siege'];

  const portefeuille = live?.encours ?? (isDemo ? kpisDemo.portefeuille : 0);
  const epargne = live?.epargne ?? (isDemo ? kpisDemo.epargne : 0);
  const impayes = live?.impayes30 ?? (isDemo ? Math.round(kpisDemo.impayes / 100000) : 0);
  const kycCount = live?.kycAValider ?? 0;

  const toProcess: QueueItem[] = live
    ? [
        {
          label: 'Validations KYC en attente',
          count: live.kycAValider,
          tone: 'danger' as const,
          href: '/bo/prospects',
        },
        {
          label: 'Demandes au comité',
          count: live.comite,
          tone: 'warning' as const,
          href: '/bo/demandes',
        },
        {
          label: 'Impayés > 30 j à relancer',
          count: live.impayes30,
          tone: 'danger' as const,
          href: '/bo/recouvrement',
        },
        {
          label: 'Relances planifiées',
          count: live.relances,
          tone: 'neutral' as const,
          href: '/bo/recouvrement',
        },
      ]
    : TO_PROCESS_DEMO;

  const recent = live?.recent ?? RECENT_DEMO;

  const structures = live?.structures ?? [];
  const maxTotal = Math.max(1, ...structures.map(x => x.encours + x.savings));
  const hint = (liveText: string) => (live ? liveText : isDemo ? 'Données de démonstration' : '…');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tableau de bord"
        large
        description={
          <>
            {scopeName ?? 'Toutes les agences'}
            {isDemo ? ' · mode démonstration' : live ? ' · données réelles' : ''}
            {scopeResolved ? ' · périmètre : agence sélectionnée' : ''}
          </>
        }
        actions={
          <>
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
          className="bg-danger-bg text-danger rounded-lg px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      <StatStrip
        ariaLabel="Indicateurs clés"
        items={[
          {
            label: 'Portefeuille en cours',
            value: fmtNumber.format(portefeuille),
            unit: 'FCFA',
            hint: hint('Encours réel'),
          },
          {
            label: 'Épargne collectée',
            value: fmtNumber.format(epargne),
            unit: 'FCFA',
            hint: hint('Soldes actifs'),
          },
          {
            label: 'Impayés > 30 jours',
            value: String(impayes),
            unit: impayes > 1 ? 'dossiers' : 'dossier',
            hint: 'À relancer',
            tone: impayes > 0 ? 'alert' : 'default',
          },
          {
            label: 'KYC à valider',
            value: String(kycCount),
            unit: kycCount > 1 ? 'prospects' : 'prospect',
            hint: hint('File des prospects'),
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
        <Card
          title="À traiter"
          className="order-first lg:order-none lg:col-start-3 lg:row-start-1"
          padded={false}
        >
          <ul className="divide-hairline divide-y">
            {toProcess.map(item => (
              <li key={item.label}>
                <Link
                  href={item.href}
                  className="hover:bg-subtle flex min-h-11 items-center gap-3 px-4 py-2.5 transition-colors sm:px-5"
                >
                  <span
                    aria-hidden
                    className={`size-2 shrink-0 rounded-full ${DOT_CLASSES[item.tone]}`}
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
          title="Encours et épargne par structure"
          className="lg:col-span-2 lg:col-start-1 lg:row-start-1"
        >
          {live && structures.length === 0 ? (
            <p className="text-muted text-sm">Aucune structure. Créez votre première agence.</p>
          ) : structures.length === 0 ? (
            <p className="text-muted text-sm">
              Le détail par structure s&apos;affiche avec des données réelles.
            </p>
          ) : (
            <ul className="space-y-4">
              {structures.map(l => {
                const total = l.encours + l.savings;
                return (
                  <li key={l.name}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-ink min-w-0 truncate font-medium">{l.name}</span>
                      <span className="tabular text-ink shrink-0">{fmt(total)}</span>
                    </div>
                    <div
                      className="bg-subtle mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
                      role="img"
                      aria-label={`${l.name} : ${Math.round((total / maxTotal) * 100)} % de la plus grosse structure`}
                    >
                      <div
                        className="bg-primary-600 h-full rounded-full"
                        style={{ width: `${(total / maxTotal) * 100}%` }}
                      />
                    </div>
                    <dl className="text-muted mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
                      <div className="flex gap-1">
                        <dt>Encours</dt>
                        <dd className="tabular text-ink">{fmt(l.encours)}</dd>
                      </div>
                      <div className="flex gap-1">
                        <dt>Épargne</dt>
                        <dd className="tabular text-ink">{fmt(l.savings)}</dd>
                      </div>
                      <div className="flex gap-1">
                        <dt>Flux du mois</dt>
                        <dd className="tabular text-ink">{fmt(l.cashFlowMonth)}</dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card
        title="Activité récente"
        subtitle={live ? 'Dernières écritures comptables' : undefined}
        padded={false}
      >
        <ul className="divide-hairline divide-y">
          {recent.length === 0 ? (
            <li className="text-muted px-4 py-4 text-sm sm:px-5">
              {live ? 'Aucune écriture pour le moment.' : 'Pas d’activité à afficher.'}
            </li>
          ) : (
            recent.map((item, i) => (
              <li key={`${item.who}-${i}`} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <Avatar name={item.who} size="sm" />
                <p className="text-ink min-w-0 flex-1 truncate text-sm">
                  <span className="font-medium">{item.who}</span>
                  <span className="text-muted"> · {item.action}</span>
                </p>
                <span className="text-muted hidden shrink-0 text-xs sm:inline">{item.time}</span>
              </li>
            ))
          )}
        </ul>
      </Card>
    </div>
  );
}
