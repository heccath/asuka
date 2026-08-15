'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { BarChart, DonutChart } from '../../components/dashboard/Charts';
import { Avatar, Button, Card, Input, Modal, Select, StatCard } from '../../components/ui';
import { useSession } from '../../components/auth/AuthGate';
import { DEMO_STRUCTURES, getScopeStructure } from '../../components/layout/ScopeSelector';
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

const ENCAISSEMENTS = [
  { label: 'Janv', a: 4_200_000, b: 3_800_000 },
  { label: 'Févr', a: 3_850_000, b: 3_900_000 },
  { label: 'Mars', a: 4_520_000, b: 4_000_000 },
  { label: 'Avr', a: 4_100_000, b: 4_150_000 },
  { label: 'Mai', a: 4_780_000, b: 4_300_000 },
  { label: 'Juin', a: 4_950_000, b: 4_400_000 },
];

const PORTEFEUILLE = [
  { label: 'Crédit commerce', value: 1_533_000, colorClass: 'fill-primary-600' },
  { label: 'Crédit groupe', value: 1_022_000, colorClass: 'fill-primary-400' },
  { label: 'Micro-entreprise', value: 657_000, colorClass: 'fill-slate-400' },
  { label: 'Épargne garantie', value: 438_000, colorClass: 'fill-success' },
];

const TO_PROCESS: { label: string; count: number; tone: 'danger' | 'warning' | 'info' | 'neutral' }[] = [
  { label: 'Validations KYC en attente', count: 4, tone: 'danger' },
  { label: 'Demandes au comité', count: 2, tone: 'warning' },
  { label: 'Clôtures de caisse à valider', count: 1, tone: 'info' },
  { label: 'Relances J+1 programmées', count: 12, tone: 'neutral' },
];

const TONE_CLASSES: Record<string, string> = {
  danger: 'bg-danger-bg text-danger',
  warning: 'bg-warning-bg text-warning',
  info: 'bg-info-bg text-info',
  neutral: 'bg-slate-100 text-slate-600',
};

const RECENT: { who: string; action: string; time: string; tone: 'success' | 'warning' | 'info' | 'neutral' }[] = [
  { who: 'Awa Diop', action: 'KYC validé — passage en client', time: 'il y a 8 min', tone: 'success' },
  { who: 'Oumar Sarr', action: 'Remboursement encaissé · 45 000 FCFA', time: 'il y a 26 min', tone: 'success' },
  { who: 'Mme Cissé', action: 'Clôture de caisse soumise (écart +2 500 FCFA)', time: 'il y a 1 h', tone: 'warning' },
  { who: 'M. Ndiaye', action: 'Demande PR-2026-0138 au comité', time: 'il y a 2 h', tone: 'info' },
  { who: 'Fatou Ba', action: 'Échéance J+7 — relance SMS envoyée', time: 'il y a 3 h', tone: 'neutral' },
];

function ToneBadge({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]}`}>
      {children}
    </span>
  );
}

// KPIs par agence (S4.2 — plan-structures-agences.md) : en mode démo, le
// tableau de bord suit le sélecteur de périmètre du header.
const SCOPE_KPIS: Record<string, { portefeuille: number; epargne: number; impayes: number; taux: string }> = {
  'demo-siege': { portefeuille: 3_650_000, epargne: 2_180_000, impayes: 450_000, taux: '96,4 %' },
  'demo-dakar': { portefeuille: 1_520_000, epargne: 980_000, impayes: 210_000, taux: '95,1 %' },
  'demo-pikine': { portefeuille: 1_180_000, epargne: 640_000, impayes: 130_000, taux: '97,2 %' },
  'demo-thies': { portefeuille: 950_000, epargne: 560_000, impayes: 110_000, taux: '96,8 %' },
};

export default function DashboardPage() {
  const { isDemo } = useSession();
  const [creditOpen, setCreditOpen] = useState(false);
  const [creditMontant, setCreditMontant] = useState('');
  const [creditSent, setCreditSent] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportSent, setExportSent] = useState(false);

  // Périmètre courant (S4.2) : le sélecteur du header porte l'agence choisie ;
  // les KPIs et le bandeau de titre suivent.
  const [scopeId] = useState<string>(() => getScopeStructure() ?? 'all');
  const [scopeName, setScopeName] = useState<string | null>(() => {
    const demo = DEMO_STRUCTURES.find(s => s.id === getScopeStructure());
    return demo?.name ?? null;
  });

  useEffect(() => {
    if (scopeId === 'all' || isDemo) return;
    fetchStructures()
      .then(list => setScopeName(list.find(s => s.id === scopeId)?.name ?? null))
      .catch(() => setScopeName(null));
  }, [isDemo, scopeId]);

  const kpis = SCOPE_KPIS[scopeId] ?? SCOPE_KPIS['demo-siege'];

  return (
    <div className="space-y-8">
      {/* Titre de page */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
            Back-office · IMF Dakar
          </p>
          <h1 className="font-display mt-1.5 text-3xl font-semibold tracking-tight text-slate-900">
            Tableau de bord
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Vue : {scopeName ?? 'Toutes les agences'} — données de démonstration.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setExportOpen(true)}>
            Exporter
          </Button>
          <Button size="sm" onClick={() => setCreditOpen(true)}>
            Nouveau crédit
          </Button>
        </div>
      </section>

      {/* Stat bar — indicateurs clés du portefeuille */}
      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Indicateurs clés"
      >
        <StatCard
          label="Portefeuille en cours"
          value={fmt(kpis.portefeuille)}
          delta={{ value: '4,2 %', direction: 'up', positive: true }}
          hint="vs mois dernier"
          tone="brand"
          icon={<WalletIcon />}
        />
        <StatCard
          label="Épargne collectée"
          value={fmt(kpis.epargne)}
          delta={{ value: '1,8 %', direction: 'up', positive: true }}
          hint="ce mois"
          tone="success"
          icon={<SavingsIcon />}
        />
        <StatCard
          label="Impayés > 30 j"
          value={fmt(kpis.impayes)}
          delta={{ value: '2 dossiers', direction: 'up', positive: false }}
          hint="à relancer"
          tone="danger"
          icon={<AlertIcon />}
        />
        <StatCard
          label="Taux de remboursement"
          value={kpis.taux}
          delta={{ value: '0,6 pt', direction: 'up', positive: true }}
          hint="objectif 95 %"
          tone="neutral"
          icon={<PercentIcon />}
        />
      </section>

      {/* Graphiques */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card
          title="Encaissements & échéances"
          subtitle="6 derniers mois — en FCFA"
          className="lg:col-span-2"
        >
          <BarChart
            data={ENCAISSEMENTS}
            seriesA="Encaissés"
            seriesB="Échéances dues"
            ariaLabel="Encaissements et échéances dues des six derniers mois"
          />
        </Card>
        <Card title="Composition du portefeuille" subtitle="Répartition par produit">
          <DonutChart
            data={PORTEFEUILLE}
            totalLabel="Total"
            ariaLabel="Composition du portefeuille par produit"
          />
        </Card>
      </div>

      {/* Files + actions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="À traiter" subtitle="Files de travail" className="lg:col-span-2">
          <ul className="divide-y divide-slate-100">
            {TO_PROCESS.map(item => (
              <li
                key={item.label}
                className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-slate-50"
              >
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

      {/* Activité récente */}
      <Card title="Activité récente" subtitle="Dernières opérations sur le portefeuille">
        <ul className="divide-y divide-slate-100">
          {RECENT.map(item => (
            <li
              key={`${item.who}-${item.action}`}
              className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-slate-50"
            >
              <Avatar name={item.who} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-slate-800">
                  <span className="font-medium">{item.who}</span> — {item.action}
                </p>
              </div>
              <span className="shrink-0 text-xs text-slate-400">{item.time}</span>
            </li>
          ))}
        </ul>
      </Card>

      {/* Nouvelle demande de crédit */}
      <Modal
        open={creditOpen}
        onClose={() => setCreditOpen(false)}
        title="Nouvelle demande de crédit"
        description="La demande passera par l'évaluation, puis le comité (double validation + OTP)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreditOpen(false)}>
              Annuler
            </Button>
            <Button
              disabled={!creditMontant || Number(creditMontant) <= 0}
              onClick={() => {
                setCreditSent(true);
                setTimeout(() => setCreditOpen(false), 1200);
              }}
            >
              Créer la demande
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Client"
              defaultValue="awa-diallo"
              options={[
                { value: 'awa-diallo', label: 'DIALLO Awa' },
                { value: 'sarr-oumar', label: 'SARR Oumar' },
                { value: 'ba-fatou', label: 'BA Fatou' },
                { value: 'fall-ndeye', label: 'FALL Ndèye' },
              ]}
            />
            <Select
              label="Produit"
              defaultValue="commerce"
              options={[
                { value: 'commerce', label: 'Crédit commerce' },
                { value: 'groupe', label: 'Crédit groupe' },
                { value: 'micro', label: 'Micro-entreprise' },
                { value: 'equipement', label: 'Crédit équipement' },
              ]}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Montant demandé"
              type="number"
              min={0}
              prefix="FCFA"
              value={creditMontant}
              onChange={e => setCreditMontant(e.target.value)}
              placeholder="250 000"
            />
            <Select
              label="Durée"
              defaultValue="12"
              options={[
                { value: '6', label: '6 mois' },
                { value: '9', label: '9 mois' },
                { value: '12', label: '12 mois' },
                { value: '18', label: '18 mois' },
              ]}
            />
          </div>
          {creditSent ? (
            <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
              Demande D-2302 créée — en attente d&apos;évaluation.
            </p>
          ) : null}
        </div>
      </Modal>

      {/* Export du portefeuille */}
      <Modal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Exporter le portefeuille"
        description="Export consolidé des indicateurs et du portefeuille."
        footer={
          <>
            <Button variant="secondary" onClick={() => setExportOpen(false)}>
              Annuler
            </Button>
            <Button
              onClick={() => {
                setExportSent(true);
                setTimeout(() => setExportOpen(false), 1200);
              }}
            >
              Générer l&apos;export
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Période"
              defaultValue="mois"
              options={[
                { value: 'mois', label: 'Ce mois' },
                { value: 'trimestre', label: 'Ce trimestre' },
                { value: 'annee', label: 'Année en cours' },
                { value: 'tout', label: 'Tout l&apos;historique' },
              ]}
            />
            <Select
              label="Format"
              defaultValue="csv"
              options={[
                { value: 'csv', label: 'CSV' },
                { value: 'excel', label: 'Excel (XLSX)' },
                { value: 'pdf', label: 'PDF' },
              ]}
            />
          </div>
          {exportSent ? (
            <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
              Export généré — téléchargement du fichier en cours.
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
