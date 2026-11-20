'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { useSession } from '../../components/auth/AuthGate';
import { Meter, Skeleton, StackedBar } from '../../components/dashboard/widgets';
import { DEMO_STRUCTURES, getScopeStructure } from '../../components/layout/ScopeSelector';
import { Avatar, Button, Card, LinkButton, PageHeader, StatStrip } from '../../components/ui';
import { fetchJournal, type ApiJournalEntry } from '../../lib/accounting';
import { ApiError } from '../../lib/api';
import { fetchArrears } from '../../lib/collections';
import { fetchApplications } from '../../lib/credits';
import { fetchProspects } from '../../lib/kyc';
import { fetchConsolidated, fetchKpis } from '../../lib/reporting';
import { fetchStructures } from '../../lib/structures';

const fmtNumber = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const fmt = (n: number): string => `${fmtNumber.format(n)} FCFA`;
const fmtPercent = (n: number): string =>
  `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(n)} %`;

type Tone = 'danger' | 'warning' | 'info' | 'neutral';

interface QueueItem {
  label: string;
  count: number;
  tone: Tone;
  href: string;
}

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
  impayes30: number;
  kycAValider: number;
  comite: number;
  relances: number;
  structures: StructureLine[];
  recent: ActivityItem[];
}

const TO_PROCESS_DEMO: QueueItem[] = [
  { label: 'Validations KYC en attente', count: 4, tone: 'danger', href: '/bo/prospects' },
  { label: 'Demandes au comité', count: 2, tone: 'warning', href: '/bo/demandes' },
  { label: 'Clôtures de caisse à valider', count: 1, tone: 'info', href: '/bo/caisse' },
  { label: 'Relances J+1 programmées', count: 12, tone: 'neutral', href: '/bo/recouvrement' },
];

const RECENT_DEMO: ActivityItem[] = [
  { who: 'Awa Diop', action: 'KYC validé — passage en client', time: 'il y a 8 min' },
  { who: 'Oumar Sarr', action: 'Remboursement encaissé · 45 000 FCFA', time: 'il y a 26 min' },
];

// Données de repli du mode démonstration (« Explorer la démo »), par agence.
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

// Ventilation de démonstration (mêmes chiffres que SCOPE_DEMO, hors siège).
const STRUCTURES_DEMO: StructureLine[] = [
  { name: 'Agence Dakar', encours: 1_520_000, savings: 980_000, cashFlowMonth: 340_000 },
  { name: 'Agence Pikine', encours: 1_180_000, savings: 640_000, cashFlowMonth: 260_000 },
  { name: 'Agence Thiès', encours: 950_000, savings: 560_000, cashFlowMonth: 220_000 },
];

const DOT: Record<Tone, string> = {
  danger: 'bg-danger',
  warning: 'bg-warning',
  info: 'bg-info',
  neutral: 'bg-faint',
};

const pct = (part: number, total: number): number => (total > 0 ? (part / total) * 100 : 0);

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

/** Charge toutes les données du tableau de bord (aucun état React ici). */
async function fetchLive(): Promise<{ live: LiveData; scopeName: string | null }> {
  const [k, c, arrears, prospects, apps, journal, structures] = await Promise.all([
    fetchKpis(),
    fetchConsolidated(),
    fetchArrears(),
    fetchProspects(),
    fetchApplications(),
    fetchJournal(),
    fetchStructures(),
  ]);
  const p =
    (k.portfolio as { encours?: number; activeLoans?: number; disbursedMonth?: number }) ?? {};
  const s = (k.savings as { balance?: number; blocked?: number; mobilizationRate?: number }) ?? {};
  const cl = (k.clients as { active?: number; prospects?: number; conversionRate?: number }) ?? {};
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
    impayes30: arrears.filter(a => a.daysOverdue > 30).length,
    kycAValider: prospects.filter(x => x.kycStatus === 'a_valider').length,
    comite: apps.filter(a => a.status === 'en_comite').length,
    relances: arrears.filter(a => a.nextAction !== null).length,
    structures: c.lines.map(l => ({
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

  // Rafraîchissement à la demande (« Actualiser » / « Réessayer »).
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
  const decaisse = live?.decaisseMois ?? (isDemo ? demo.decaisse : 0);
  const clientsActifs = live?.clientsActifs ?? (isDemo ? demo.clients : 0);
  const prospects = live?.prospects ?? (isDemo ? demo.prospects : 0);
  const mobilisation =
    live?.mobilisation ?? (isDemo ? pct(demo.epargne, demo.epargne + demo.encours) : 0);
  const conversion =
    live?.conversion ?? (isDemo ? pct(demo.clients, demo.clients + demo.prospects) : 0);
  const impayes = live?.impayes30 ?? (isDemo ? 5 : 0);

  const toProcess: QueueItem[] = live
    ? [
        {
          label: 'Validations KYC en attente',
          count: live.kycAValider,
          tone: 'danger',
          href: '/bo/prospects',
        },
        {
          label: 'Demandes au comité',
          count: live.comite,
          tone: 'warning',
          href: '/bo/demandes',
        },
        {
          label: 'Impayés de plus de 30 jours',
          count: live.impayes30,
          tone: 'danger',
          href: '/bo/recouvrement',
        },
        {
          label: 'Relances planifiées',
          count: live.relances,
          tone: 'neutral',
          href: '/bo/recouvrement',
        },
      ]
    : TO_PROCESS_DEMO;
  const urgent = toProcess.filter(i => i.tone === 'danger' && i.count > 0).length;

  const recent = live?.recent ?? RECENT_DEMO;
  const structures = live?.structures ?? (isDemo ? STRUCTURES_DEMO : []);
  const maxTotal = Math.max(1, ...structures.map(x => x.encours + x.savings));

  const now = new Date();
  const firstName = user?.name.split(' ')[0] ?? '';
  const dateLabel = now.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const source = isDemo ? 'démonstration' : live ? 'données réelles' : '';
  const hint = (text: string) => (loading ? undefined : text);
  const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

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

      {loading ? (
        <div
          aria-busy="true"
          aria-label="Chargement des indicateurs"
          className="border-hairline bg-hairline grid grid-cols-2 gap-px overflow-hidden rounded-xl border lg:grid-cols-4"
        >
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="bg-surface space-y-3 p-4 sm:p-5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-3 w-20" />
            </div>
          ))}
        </div>
      ) : (
        <StatStrip
          ariaLabel="Indicateurs clés"
          items={[
            {
              label: 'Portefeuille en cours',
              value: fmtNumber.format(encours),
              unit: 'FCFA',
              hint: hint(
                live
                  ? `${live.pretsActifs} ${plural(live.pretsActifs, 'prêt actif', 'prêts actifs')}`
                  : 'Données de démonstration'
              ),
            },
            {
              label: 'Épargne collectée',
              value: fmtNumber.format(epargne),
              unit: 'FCFA',
              hint: hint(
                live ? `dont ${fmt(live.epargneBloquee)} bloqués` : 'Données de démonstration'
              ),
            },
            {
              label: 'Décaissé ce mois',
              value: fmtNumber.format(decaisse),
              unit: 'FCFA',
              hint: hint(live ? 'Décaissements exécutés' : 'Données de démonstration'),
            },
            {
              label: 'Clients actifs',
              value: fmtNumber.format(clientsActifs),
              hint: hint(
                `${fmtNumber.format(prospects)} ${plural(prospects, 'prospect', 'prospects')} en cours`
              ),
            },
          ]}
        />
      )}

      <Card title="Santé du portefeuille">
        {loading ? (
          <div className="grid gap-6 sm:grid-cols-3">
            {[0, 1, 2].map(i => (
              <div key={i} className="space-y-3">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-7 w-20" />
                <Skeleton className="h-1.5 w-full" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-3">
            <Meter
              label="Taux de mobilisation"
              value={fmtPercent(mobilisation)}
              percent={mobilisation}
              hint="Épargne collectée rapportée à l'épargne et à l'encours cumulés."
            />
            <Meter
              label="Conversion des prospects"
              value={fmtPercent(conversion)}
              percent={conversion}
              hint="Part des contacts devenue clients actifs."
            />
            <div className="min-w-0">
              <p className="text-muted text-sm">Impayés de plus de 30 jours</p>
              <p
                className={`font-display tabular mt-1 text-2xl leading-none font-semibold ${
                  impayes > 0 ? 'text-danger' : 'text-ink'
                }`}
              >
                {impayes}{' '}
                <span className="text-muted text-sm font-medium">
                  {plural(impayes, 'dossier', 'dossiers')}
                </span>
              </p>
              <Link
                href="/bo/recouvrement"
                className="text-accent-hover mt-3 inline-block text-sm font-medium hover:underline"
              >
                Ouvrir le recouvrement
              </Link>
            </div>
          </div>
        )}
      </Card>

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
                  <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[item.tone]}`} />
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
          actions={
            structures.length > 0 ? (
              <ul className="text-muted flex items-center gap-4 text-xs">
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="bg-primary-600 size-2.5 rounded-sm" />
                  Encours
                </li>
                <li className="flex items-center gap-1.5">
                  <span aria-hidden className="bg-ochre size-2.5 rounded-sm" />
                  Épargne
                </li>
              </ul>
            ) : null
          }
          className="lg:col-span-2 lg:col-start-1 lg:row-start-1"
        >
          {loading ? (
            <div className="space-y-5">
              {[0, 1, 2].map(i => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-2 w-full" />
                </div>
              ))}
            </div>
          ) : live && structures.length === 0 ? (
            <div className="py-4 text-center">
              <p className="text-ink text-sm font-medium">Aucune structure pour le moment</p>
              <p className="text-muted mt-1 text-sm">
                Créez votre première agence pour suivre ses encours et son épargne.
              </p>
              <LinkButton href="/bo/agences" size="sm" className="mt-4">
                Créer une agence
              </LinkButton>
            </div>
          ) : structures.length === 0 ? (
            <p className="text-muted text-sm">
              Le détail par structure s&apos;affiche avec des données réelles.
            </p>
          ) : (
            <ul className="space-y-5">
              {structures.map(l => {
                const total = l.encours + l.savings;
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
                        max={maxTotal}
                        label={`${l.name} : encours ${fmt(l.encours)}, épargne ${fmt(l.savings)}`}
                      />
                    </div>
                    <dl className="text-muted mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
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
        {recent.length === 0 ? (
          <p className="text-muted px-4 py-6 text-sm sm:px-5">
            {live ? 'Aucune écriture pour le moment.' : 'Pas d’activité à afficher.'}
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
                <span className="text-muted hidden shrink-0 text-xs sm:inline">{item.time}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
