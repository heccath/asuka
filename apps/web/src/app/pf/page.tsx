// Tableau de bord de la console plateforme (Phase B — super admin) :
// KPIs globaux, files de travail (onboardings, tickets, factures) et activité
// récente. Données de démonstration — branchement API en Phase E.
'use client';

import Link from 'next/link';

import { Badge, Button, Card, StatCard } from '../../components/ui';

const TO_PROCESS: { label: string; count: number; tone: 'danger' | 'warning' | 'info' | 'neutral' }[] = [
  { label: 'Onboardings à terminer (wizard)', count: 3, tone: 'warning' },
  { label: 'Tickets support ouverts', count: 5, tone: 'danger' },
  { label: 'Factures à relancer', count: 2, tone: 'info' },
  { label: 'Opérateurs en période d’essai', count: 4, tone: 'neutral' },
];

const TONE_CLASSES: Record<string, string> = {
  danger: 'bg-danger-bg text-danger',
  warning: 'bg-warning-bg text-warning',
  info: 'bg-info-bg text-info',
  neutral: 'bg-slate-100 text-slate-600',
};

const ACTIVITY: { tenant: string; action: string; time: string; tone: 'success' | 'warning' | 'info' }[] = [
  { tenant: 'RECIT2', action: 'Opérateur créé — wizard 10/10 terminé', time: 'il y a 12 min', tone: 'success' },
  { tenant: 'PILOT1', action: 'Facture INV-2026-014 réglée (253 300 FCFA)', time: 'il y a 1 h', tone: 'success' },
  { tenant: 'DEMO', action: 'Ticket support #42 ouvert (import CSV)', time: 'il y a 2 h', tone: 'info' },
  { tenant: 'SOLEIL', action: 'Suspension demandée — période d’essai expirée', time: 'il y a 3 h', tone: 'warning' },
];

export default function PfDashboardPage() {
  return (
    <div className="space-y-8">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Console plateforme
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Tableau de bord</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Vue consolidée de la plateforme : opérateurs, facturation et santé des IMF.
        </p>
      </section>

      {/* KPIs */}
      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Indicateurs de la plateforme"
      >
        <StatCard
          label="Opérateurs actifs"
          value="12"
          delta={{ value: '+2', direction: 'up', positive: true }}
          hint="ce trimestre"
          tone="brand"
        />
        <StatCard
          label="CA abonnements (mois)"
          value="4,2 M FCFA"
          delta={{ value: '+8,1 %', direction: 'up', positive: true }}
          hint="vs mois dernier"
          tone="success"
        />
        <StatCard
          label="Utilisateurs plateforme"
          value="312"
          delta={{ value: '+24', direction: 'up', positive: true }}
          hint="tous tenants"
          tone="neutral"
        />
        <StatCard
          label="Opérateurs en alerte"
          value="1"
          delta={{ value: 'santé dégradée', direction: 'up', positive: false }}
          hint="à revoir"
          tone="danger"
        />
      </section>

      {/* Files + actions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="À traiter" subtitle="Files de travail de la plateforme" className="lg:col-span-2">
          <ul className="divide-y divide-slate-100">
            {TO_PROCESS.map(item => (
              <li
                key={item.label}
                className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-slate-50"
              >
                <span className="text-[13px] text-slate-700">{item.label}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE_CLASSES[item.tone]}`}>
                  {item.count}
                </span>
              </li>
            ))}
          </ul>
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
                  className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <span aria-hidden className="bg-primary-100 text-primary-700 size-1.5 rounded-full" />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {/* Activité récente */}
      <Card title="Activité récente" subtitle="Derniers événements de la plateforme">
        <ul className="divide-y divide-slate-100">
          {ACTIVITY.map(item => (
            <li
              key={`${item.tenant}-${item.action}`}
              className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-slate-50"
            >
              <Badge tone="brand">{item.tenant}</Badge>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-slate-800">{item.action}</p>
              </div>
              <span className="shrink-0 text-xs text-slate-400">{item.time}</span>
            </li>
          ))}
        </ul>
      </Card>

      {/* CTA supervision */}
      <Card
        title="Santé de la plateforme"
        subtitle="Disponibilité, latence et usage — mesure en continu"
        actions={
          <Link href="/pf/supervision">
            <Button size="sm" variant="secondary">
              Ouvrir la supervision
            </Button>
          </Link>
        }
      >
        <div className="grid grid-cols-2 gap-4 text-center sm:grid-cols-4">
          {[
            ['Disponibilité API', '99,98 %'],
            ['Latence p95', '5,3 ms'],
            ['SMS livrés (mois)', '128 400'],
            ['Transactions (mois)', '56 200'],
          ].map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-slate-50 px-3 py-4">
              <p className="text-xs text-slate-400 uppercase">{k}</p>
              <p className="font-display mt-1 text-lg font-semibold text-slate-900">{v}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
