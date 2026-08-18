// Contrats de crédit (SC-BO-10/13 — US-C-23 → 28) : contrats réels + agrégats
// portefeuille (GET /api/v1/credits/contracts). Mode démo : repli local.
'use client';

import { useEffect, useState } from 'react';

import { Badge, Button, Card, DataTable, Modal, StatCard, Tabs, type Column } from '../../../components/ui';
import { DetailGrid } from '../../../components/ui/DetailGrid';
import { useSession } from '../../../components/auth/AuthGate';
import { ApiError } from '../../../lib/api';
import { fetchContracts, type ApiContract } from '../../../lib/credits';

interface DemoCredit {
  id: string;
  contractNo: string;
  client: string;
  montant: number;
  taux: string;
  prochaineEcheance: string;
  statut: 'actif' | 'solde';
}

const DEMO_CREDITS: DemoCredit[] = [
  {
    id: 'C-1',
    contractNo: 'CT-2026-001',
    client: 'Fatou Ndiaye',
    montant: 800_000,
    taux: '24 %',
    prochaineEcheance: '1 200 000 FCFA — 15 sept. 2026',
    statut: 'actif',
  },
  {
    id: 'C-2',
    contractNo: 'CT-2026-002',
    client: 'Ibrahima Fall',
    montant: 2_500_000,
    taux: '20 %',
    prochaineEcheance: '1 450 000 FCFA — 20 sept. 2026',
    statut: 'actif',
  },
  {
    id: 'C-3',
    contractNo: 'CT-2025-118',
    client: 'Aminata Sow',
    montant: 450_000,
    taux: '24 %',
    prochaineEcheance: '— (solde)',
    statut: 'solde',
  },
];

const fmt = (n: number): string => n.toLocaleString('fr-FR') + ' FCFA';
const fmtPct = (n: number): string =>
  (n * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %';

function formatDate(d: string | null): string {
  if (!d) return '—';
  const [y, m, day] = d.slice(0, 10).split('-');
  return `${day} ${['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'][Number(m) - 1]} ${y}`;
}

export default function CreditsPage() {
  const { isDemo } = useSession();
  const [contracts, setContracts] = useState<ApiContract[]>([]);
  const [summary, setSummary] = useState({ active: 0, outstanding: 0, avgRate: null as number | null, late: 0 });
  const [selected, setSelected] = useState<ApiContract | DemoCredit | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    fetchContracts()
      .then(r => {
        if (!cancelled) {
          setContracts(r.contracts);
          setSummary(r.summary);
          setLoaded(true);
        }
      })
      .catch(err => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Contrats indisponibles.');
          setLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  const columns: Column<ApiContract | DemoCredit>[] = [
    { key: 'contractNo', header: 'Contrat', render: row => <span className="font-medium">{row.contractNo}</span> },
    {
      key: 'client',
      header: 'Client',
      render: row => ('clientName' in row ? (row.clientName ?? '—') : (row as DemoCredit).client),
    },
    {
      key: 'montant',
      header: 'Montant',
      render: row => {
        const m = 'amount' in row ? row.amount : (row as DemoCredit).montant;
        return <span className="tabular font-medium">{fmt(m)}</span>;
      },
    },
    {
      key: 'taux',
      header: 'Taux',
      render: row =>
        'interestRate' in row
          ? row.interestRate == null
            ? '—'
            : fmtPct(row.interestRate)
          : (row as DemoCredit).taux,
    },
    {
      key: 'prochaineEcheance',
      header: 'Prochaine échéance',
      render: row =>
        'nextDueDate' in row
          ? row.nextDueDate == null
            ? '— (solde)'
            : `${fmt(row.nextAmount ?? 0)} — ${formatDate(row.nextDueDate)}`
          : (row as DemoCredit).prochaineEcheance,
    },
    {
      key: 'statut',
      header: 'Statut',
      render: row => {
        const status = 'status' in row ? row.status : (row as DemoCredit).statut;
        return (
          <Badge tone={status === 'actif' ? 'success' : 'neutral'}>
            {status === 'actif' ? 'Actif' : 'Soldé'}
          </Badge>
        );
      },
    },
  ];

  const demoRows: DemoCredit[] = isDemo ? DEMO_CREDITS : [];
  const liveRows = isDemo ? [] : contracts;

  const encours = isDemo
    ? DEMO_CREDITS.filter(c => c.statut === 'actif').length
    : summary.active;
  const volume = isDemo
    ? DEMO_CREDITS.filter(c => c.statut === 'actif').reduce((s, c) => s + c.montant, 0)
    : summary.outstanding;

  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Crédits</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Contrats actifs, échéanciers et décaissements (US-C-23 → 28).{' '}
          {isDemo ? '— mode démonstration' : loaded ? '— Données API' : ''}
        </p>
      </section>

      {error ? (
        <p className="rounded-xl border border-danger-bg bg-danger-bg/40 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Contrats actifs" value={String(encours)} />
        <StatCard label="Encours total" value={fmt(volume)} />
        <StatCard
          label="Taux moyen"
          value={isDemo ? '22,7 %' : summary.avgRate == null ? '—' : fmtPct(summary.avgRate)}
        />
        <StatCard
          label="Échéances en retard"
          value={isDemo ? '3,2 % (PAR 30)' : String(summary.late)}
          hint={isDemo ? 'PAR 30' : 'échéances impayées'}
        />
      </div>

      <Card
        title="Contrats de crédit"
        subtitle={isDemo ? '3 contrats de démonstration' : loaded ? 'Données API' : 'Chargement…'}
      >
        {!isDemo && loaded && contracts.length === 0 ? (
          <p className="px-2.5 py-3 text-sm text-slate-500">Aucun contrat émis pour le moment.</p>
        ) : (
          <DataTable
            columns={columns}
            data={isDemo ? demoRows : liveRows}
            rowKey={r => r.id}
            onRowClick={row => setSelected(row)}
          />
        )}
      </Card>

      {/* Détail du contrat — échéancier intégré (onglet) */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        size="lg"
        title={selected ? `Contrat ${selected.contractNo}` : 'Contrat'}
        description={
          selected
            ? `${'clientName' in selected ? (selected.clientName ?? '') : (selected as DemoCredit).client} · ${'status' in selected ? (selected.status === 'actif' ? 'en cours' : 'soldé') : (selected as DemoCredit).statut === 'actif' ? 'en cours' : 'soldé'}`
            : undefined
        }
        footer={
          selected ? (
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Fermer
            </Button>
          ) : null
        }
      >
        {selected ? (
          <Tabs
            ariaLabel="Détails du contrat"
            tabs={[
              {
                id: 'details',
                label: 'Détails',
                content: (
                  <DetailGrid
                    items={
                      'status' in selected
                        ? [
                            ['Contrat', selected.contractNo],
                            ['Client', selected.clientName ?? '—'],
                            ['Montant', fmt(selected.amount)],
                            ['Taux', selected.interestRate == null ? '—' : fmtPct(selected.interestRate)],
                            ['Prochaine échéance', formatDate(selected.nextDueDate)],
                            ['Montant à venir', fmt(selected.nextAmount ?? 0)],
                            ['Échéances restantes', String(selected.remaining)],
                            ['Statut', selected.status === 'actif' ? 'Actif' : 'Soldé'],
                          ]
                        : [
                            ['Contrat', (selected as DemoCredit).contractNo],
                            ['Client', (selected as DemoCredit).client],
                            ['Montant', fmt((selected as DemoCredit).montant)],
                            ['Taux', (selected as DemoCredit).taux],
                            ['Prochaine échéance', (selected as DemoCredit).prochaineEcheance],
                            ['Échéances restantes', (selected as DemoCredit).statut === 'actif' ? '4' : '0'],
                            ['Statut', (selected as DemoCredit).statut === 'actif' ? 'Actif' : 'Soldé'],
                          ]
                    }
                  />
                ),
              },
              {
                id: 'echeancier',
                label: 'Échéancier',
                content:
                  isDemo && 'statut' in selected && selected.statut === 'actif' ? (
                    <div className="space-y-2">
                      {[
                        ['1', '15 sept. 2026', '150 000', '30 000', '180 000', 'Payée'],
                        ['2', '15 oct. 2026', '150 000', '30 000', '180 000', 'Payée'],
                        ['3', '15 nov. 2026', '150 000', '30 000', '180 000', 'À venir'],
                        ['4', '15 déc. 2026', '150 000', '30 000', '180 000', 'À venir'],
                      ].map(([num, date, principal, interets, total, statut]) => (
                        <div
                          key={num}
                          className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2.5 text-[13px]"
                        >
                          <span className="tabular w-8 text-slate-400">{num}</span>
                          <span className="w-28 text-slate-700">{date}</span>
                          <span className="tabular hidden text-slate-500 sm:block">P {principal}</span>
                          <span className="tabular hidden text-slate-500 sm:block">I {interets}</span>
                          <span className="tabular w-24 text-right font-medium">{total} FCFA</span>
                          <Badge tone={statut === 'Payée' ? 'success' : 'neutral'}>{statut}</Badge>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">
                      {'status' in selected && selected.status === 'solde'
                        ? 'Contrat soldé — aucun remboursement en cours.'
                        : isDemo
                          ? 'Contrat soldé — aucun remboursement en cours.'
                          : `Prochaine échéance ${formatDate(('status' in selected ? selected : null)?.nextDueDate ?? null)} — ${fmt(('status' in selected ? selected : null)?.nextAmount ?? 0)} (${('status' in selected ? selected : null)?.remaining ?? 0} restantes). Le détail complet est consultable dans la demande d'origine.`}
                    </p>
                  ),
              },
            ]}
          />
        ) : null}
      </Modal>
    </div>
  );
}