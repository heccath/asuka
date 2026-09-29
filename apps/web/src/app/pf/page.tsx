// Tableau de bord de la console plateforme (super admin) — branché sur
// /api/v1/platform/supervision (US-P-25) : KPIs réels, files de travail et
// activité des opérateurs. Mode démo (« Explorer la démo ») : repli local.
'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { useSession } from '../../components/auth/AuthGate';
import { Badge, Button, Card, PageHeader, StatCard } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { fetchSupervision, type ApiSupervisionRow } from '../../lib/platform-operators';

const TO_PROCESS_DEMO: {
  label: string;
  count: number;
  tone: 'danger' | 'warning' | 'info' | 'neutral';
}[] = [
  { label: 'Onboardings à terminer (wizard)', count: 3, tone: 'warning' },
  { label: 'Tickets support ouverts', count: 5, tone: 'danger' },
  { label: 'Factures à relancer', count: 2, tone: 'info' },
  { label: 'Opérateurs en période d’essai', count: 4, tone: 'neutral' },
];

const ACTIVITY_DEMO: {
  tenant: string;
  action: string;
  time: string;
  tone: 'success' | 'warning' | 'info';
}[] = [
  {
    tenant: 'RECIT2',
    action: 'Opérateur créé — wizard 10/10 terminé',
    time: 'il y a 12 min',
    tone: 'success',
  },
  {
    tenant: 'PILOT1',
    action: 'Facture INV-2026-014 réglée (253 300 FCFA)',
    time: 'il y a 1 h',
    tone: 'success',
  },
  {
    tenant: 'DEMO',
    action: 'Ticket support #42 ouvert (import CSV)',
    time: 'il y a 2 h',
    tone: 'info',
  },
  {
    tenant: 'SOLEIL',
    action: 'Suspension demandée — période d’essai expirée',
    time: 'il y a 3 h',
    tone: 'warning',
  },
];

const TONE_CLASSES: Record<string, string> = {
  danger: 'bg-danger-bg text-danger',
  warning: 'bg-warning-bg text-warning',
  info: 'bg-info-bg text-info',
  neutral: 'bg-elevated text-muted',
};

const fmtInt = (n: number): string =>
  new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(n);

function timeAgo(iso: string | null): string {
  if (!iso) return 'jamais';
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  return `il y a ${Math.floor(h / 24)} j`;
}

export default function PfDashboardPage() {
  const { isDemo } = useSession();
  const [tenants, setTenants] = useState<ApiSupervisionRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    fetchSupervision()
      .then(rows => {
        if (!cancelled) {
          setTenants(rows);
          setLoaded(true);
        }
      })
      .catch(err => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Indicateurs indisponibles.');
          setLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  const actifs = tenants.filter(t => t.status === 'actif').length;
  const essai = tenants.filter(t => t.status === 'essai').length;
  const totalUsers = tenants.reduce((s, t) => s + t.users, 0);
  const aRelancer = tenants.filter(t => t.impaye_facturation > 0).length;

  const toProcess = isDemo
    ? TO_PROCESS_DEMO
    : [
        {
          label: 'Onboardings à terminer (wizard)',
          count: tenants.filter(t => t.wizard_done < t.wizard_total).length,
          tone: 'warning' as const,
        },
        {
          label: 'Opérateurs en période d’essai',
          count: essai,
          tone: 'neutral' as const,
        },
        {
          label: 'Factures à relancer',
          count: aRelancer,
          tone: 'info' as const,
        },
        {
          label: 'Opérateurs avec activité récente',
          count: tenants.filter(t => t.derniere_activite).length,
          tone: 'danger' as const,
        },
      ].filter(item => item.count > 0);

  const activity = isDemo
    ? ACTIVITY_DEMO.map(a => ({ tenant: a.tenant, action: a.action, time: a.time }))
    : [...tenants]
        .filter(t => t.derniere_activite)
        .sort((a, b) => (b.derniere_activite ?? '').localeCompare(a.derniere_activite ?? ''))
        .slice(0, 8)
        .map(t => ({
          tenant: t.code,
          action: `${t.name} — ${t.contracts_actifs} contrats actifs · ${t.clients} clients`,
          time: timeAgo(t.derniere_activite),
        }));

  const healthStats = isDemo
    ? [
        ['Disponibilité API', '99,98 %'],
        ['Latence p95', '5,3 ms'],
        ['SMS livrés (mois)', '128 400'],
        ['Transactions (mois)', '56 200'],
      ]
    : [
        ['Opérateurs', String(tenants.length)],
        ['Contrats actifs', fmtInt(tenants.reduce((s, t) => s + t.contracts_actifs, 0))],
        ['Clients', fmtInt(tenants.reduce((s, t) => s + t.clients, 0))],
        ['Structures', fmtInt(tenants.reduce((s, t) => s + t.structures, 0))],
      ];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Console plateforme"
        title="Tableau de bord"
        description={
          <>
            Vue consolidée de la plateforme : opérateurs, facturation et santé des IMF.{' '}
            {isDemo ? '— mode démonstration' : loaded ? '— Données API' : ''}
          </>
        }
      />

      {error ? (
        <p className="border-danger-bg bg-danger-bg/40 text-danger rounded-xl border px-4 py-3 text-sm">
          {error}
        </p>
      ) : null}

      {/* KPIs */}
      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Indicateurs de la plateforme"
      >
        <StatCard
          label="Opérateurs actifs"
          value={isDemo ? '12' : String(actifs)}
          hint={isDemo ? 'ce trimestre' : 'statut actif'}
          tone="brand"
        />
        <StatCard
          label="Opérateurs en essai"
          value={isDemo ? '4' : String(essai)}
          hint={isDemo ? 'période d’essai' : 'onboarding en cours'}
          tone="warning"
        />
        <StatCard
          label="Utilisateurs plateforme"
          value={isDemo ? '312' : fmtInt(totalUsers)}
          hint={isDemo ? 'tous tenants' : 'tous opérateurs'}
          tone="neutral"
        />
        <StatCard
          label="Opérateurs à relancer"
          value={isDemo ? '2' : String(aRelancer)}
          hint={isDemo ? 'factures impayées' : 'facture impayée'}
          tone="danger"
        />
      </section>

      {/* Files + actions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card
          title="À traiter"
          subtitle={
            isDemo ? 'Files de travail — démonstration' : 'Files de travail de la plateforme'
          }
          className="lg:col-span-2"
        >
          {toProcess.length === 0 && !isDemo ? (
            <p className="text-muted px-2.5 py-3 text-sm">Rien à traiter — aucun opérateur.</p>
          ) : (
            <ul className="divide-hairline divide-y">
              {toProcess.map(item => (
                <li
                  key={item.label}
                  className="hover:bg-elevated flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 transition-colors"
                >
                  <span className="text-ink text-[13px]">{item.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE_CLASSES[item.tone]}`}
                  >
                    {item.count}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Actions rapides" subtitle="Les entrées les plus fréquentes">
          <ul className="space-y-1">
            {[
              ['/pf/operateurs', 'Créer un opérateur'],
              ['/pf/supervision', 'Supervision & santé'],
              ['/pf/facturation', 'Facturation'],
              ['/pf/utilisateurs', 'Utilisateurs plateforme'],
            ].map(([href, label]) => (
              <li key={href}>
                <Link
                  href={href}
                  className="text-ink hover:bg-elevated flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition-colors"
                >
                  <span
                    aria-hidden
                    className="bg-accent-soft text-accent-hover size-1.5 rounded-full"
                  />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {/* Activité récente */}
      <Card
        title="Activité récente"
        subtitle={isDemo ? 'Démonstration' : 'Derniers opérateurs actifs'}
      >
        {activity.length === 0 && !isDemo ? (
          <p className="text-muted px-2.5 py-3 text-sm">Aucun opérateur actif pour le moment.</p>
        ) : (
          <ul className="divide-hairline divide-y">
            {activity.map(item => (
              <li
                key={`${item.tenant}-${item.action}`}
                className="hover:bg-elevated flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition-colors"
              >
                <Badge tone="brand">{item.tenant}</Badge>
                <div className="min-w-0 flex-1">
                  <p className="text-ink truncate text-[13px]">{item.action}</p>
                </div>
                <span className="text-muted shrink-0 text-xs">{item.time}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Santé de la plateforme */}
      <Card
        title="Santé de la plateforme"
        subtitle={isDemo ? 'Démonstration' : 'Mesure en continu — supervision US-P-25'}
        actions={
          <Link href="/pf/supervision">
            <Button size="sm" variant="secondary">
              Ouvrir la supervision
            </Button>
          </Link>
        }
      >
        <div className="grid grid-cols-2 gap-4 text-center sm:grid-cols-4">
          {healthStats.map(([k, v]) => (
            <div key={k} className="bg-elevated rounded-2xl px-3 py-4">
              <p className="text-muted text-xs uppercase">{k}</p>
              <p className="font-display text-ink mt-1 text-lg font-semibold">{v}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
