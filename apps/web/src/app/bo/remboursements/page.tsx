// Remboursements (SC-BO-22 — Sprint 7–8) : échéances par contrat, encaissements
// et solde. Données de démonstration en socle — branchement sur
// POST /api/v1/repayments avec l'auth réelle.
'use client';

import { useState } from 'react';

import { Badge, Button, Card, DataTable, Modal, StatCard, type Column } from '../../../components/ui';
import { DetailGrid } from '../../../components/ui/DetailGrid';

interface RepaymentRow {
  id: string;
  contractNo: string;
  client: string;
  echeance: string;
  montantDu: number;
  paye: number;
  statut: string;
  retard: string;
}

const DEMO_REPAYMENTS: RepaymentRow[] = [
  {
    id: 'R-1',
    contractNo: 'CT-2026-001',
    client: 'Fatou Ndiaye',
    echeance: '15 sept. 2026',
    montantDu: 120_000,
    paye: 120_000,
    statut: 'payee',
    retard: '—',
  },
  {
    id: 'R-2',
    contractNo: 'CT-2026-002',
    client: 'Ibrahima Fall',
    echeance: '20 sept. 2026',
    montantDu: 145_000,
    paye: 145_000,
    statut: 'payee',
    retard: '—',
  },
  {
    id: 'R-3',
    contractNo: 'CT-2026-003',
    client: 'Aminata Sow',
    echeance: '05 sept. 2026',
    montantDu: 90_000,
    paye: 60_000,
    statut: 'partielle',
    retard: 'J+7 · 2 400 FCFA',
  },
  {
    id: 'R-4',
    contractNo: 'CT-2026-004',
    client: 'Ousmane Ba',
    echeance: '28 août 2026',
    montantDu: 110_000,
    paye: 0,
    statut: 'impayee',
    retard: 'J+15 · 6 600 FCFA',
  },
];

const restant = (r: RepaymentRow): number => r.montantDu - r.paye;

export default function RemboursementsPage() {
  const [encaisse, setEncaisser] = useState<RepaymentRow | null>(null);
  const [montant, setMontant] = useState('');
  const [mode, setMode] = useState('guichet');
  const [sent, setSent] = useState(false);

  const openEncaisser = (row: RepaymentRow) => {
    setEncaisser(row);
    setMontant(String(restant(row)));
    setMode('guichet');
    setSent(false);
  };

  const columns: Column<RepaymentRow>[] = [
    { key: 'contractNo', header: 'Contrat', render: row => row.contractNo },
    { key: 'client', header: 'Client', render: row => row.client },
    { key: 'echeance', header: 'Échéance', render: row => row.echeance },
    {
      key: 'montantDu',
      header: 'Montant dû',
      render: row => row.montantDu.toLocaleString('fr-FR') + ' FCFA',
    },
    {
      key: 'paye',
      header: 'Payé',
      render: row => row.paye.toLocaleString('fr-FR') + ' FCFA',
    },
    {
      key: 'statut',
      header: 'Statut',
      render: row => (
        <Badge
          tone={
            row.statut === 'payee' ? 'success' : row.statut === 'partielle' ? 'warning' : 'danger'
          }
        >
          {row.statut === 'payee'
            ? 'Payée'
            : row.statut === 'partielle'
              ? 'Partielle'
              : 'Impayée'}
        </Badge>
      ),
    },
    { key: 'retard', header: 'Retard', render: row => row.retard },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row =>
        row.statut === 'payee' ? null : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => openEncaisser(row)}
            aria-label={`Encaisser ${row.client} — ${row.contractNo}`}
            title="Encaisser cette échéance"
            className="text-primary-600 grid !h-8 !w-8 place-items-center !p-0 hover:bg-primary-50"
          >
            <svg aria-hidden className="size-4.5" viewBox="0 0 20 20" fill="currentColor">
              <path d="M10.75 2.75a.75.75 0 0 0-1.5 0v8.44L6.44 8.34a.75.75 0 1 0-1.06 1.06l4.25 4.25a.75.75 0 0 0 1.06 0l4.25-4.25a.75.75 0 1 0-1.06-1.06l-2.81 2.81V2.75ZM4.75 16.25a.75.75 0 0 0 0 1.5h10.5a.75.75 0 0 0 0-1.5H4.75Z" />
            </svg>
          </Button>
        ),
    },
  ];

  const recouvre = DEMO_REPAYMENTS.reduce(
    (s, r) => s + r.paye,
    0
  );
  const enRetard = DEMO_REPAYMENTS.filter(r => r.statut !== 'payee').length;
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Remboursements
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Échéances, imputation exacte et intérêts de retard (US-C-29 → 33).
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Encaissé (mois)" value={recouvre.toLocaleString('fr-FR') + ' FCFA'} />
        <StatCard label="Échéances en retard" value={String(enRetard)} />
        <StatCard label="Intérêts de retard (mois)" value="9 000 FCFA" />
        <StatCard label="Taux de recouvrement" value="94,2 %" />
      </div>

      <Card title="Échéances par contrat">
        <DataTable columns={columns} data={DEMO_REPAYMENTS} rowKey={r => r.id} />
      </Card>

      {/* Encaissement d'échéance */}
      <Modal
        open={encaisse !== null}
        onClose={() => setEncaisser(null)}
        title={encaisse ? `Encaisser — ${encaisse.contractNo}` : 'Encaisser'}
        description={encaisse ? `${encaisse.client} · échéance du ${encaisse.echeance}` : undefined}
        footer={
          encaisse ? (
            <>
              <Button variant="secondary" onClick={() => setEncaisser(null)}>
                Annuler
              </Button>
              <Button
                disabled={!montant || Number(montant) <= 0}
                onClick={() => {
                  setSent(true);
                  setTimeout(() => setEncaisser(null), 1200);
                }}
              >
                Valider l&apos;encaissement
              </Button>
            </>
          ) : null
        }
      >
        {encaisse ? (
          <div className="space-y-4">
            <DetailGrid
              items={[
                ['Montant dû', encaisse.montantDu.toLocaleString('fr-FR') + ' FCFA'],
                ['Déjà payé', encaisse.paye.toLocaleString('fr-FR') + ' FCFA'],
                ['Restant dû', restant(encaisse).toLocaleString('fr-FR') + ' FCFA'],
                ['Retard', encaisse.retard],
              ]}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="remb-montant" className="mb-1.5 block text-sm font-medium text-slate-700">
                  Montant encaissé
                </label>
                <div className="relative">
                  <input
                    id="remb-montant"
                    type="number"
                    min={0}
                    value={montant}
                    onChange={e => setMontant(e.target.value)}
                    className="focus:border-primary-500 focus:ring-primary-100 h-10 w-full rounded-xl border border-slate-300 bg-white pr-3 pl-3 text-sm text-slate-900 transition-colors focus:ring-2 focus:outline-none"
                  />
                  <span className="text-slate-400 pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs">
                    FCFA
                  </span>
                </div>
              </div>
              <div>
                <label htmlFor="remb-mode" className="mb-1.5 block text-sm font-medium text-slate-700">
                  Mode de paiement
                </label>
                <select
                  id="remb-mode"
                  value={mode}
                  onChange={e => setMode(e.target.value)}
                  className="focus:border-primary-500 focus:ring-primary-100 h-10 w-full appearance-none rounded-xl border border-slate-300 bg-white px-3 pr-9 text-sm text-slate-900 transition-colors focus:ring-2 focus:outline-none"
                >
                  <option value="guichet">Guichet</option>
                  <option value="mobile_money">Mobile money</option>
                  <option value="bank">Virement bancaire</option>
                </select>
              </div>
            </div>
            {sent ? (
              <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
                Encaissement enregistré — reçu numéroté généré.
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
