// Remboursements (SC-BO-22 — Sprint 7–8) : échéances par contrat, encaissements
// et solde. Données de démonstration en socle — branchement sur
// POST /api/v1/repayments avec l'auth réelle.
'use client';

import { Badge, Card, DataTable, StatCard, type Column } from '../../../components/ui';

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
];

export default function RemboursementsPage() {
  const recouvre = DEMO_REPAYMENTS.reduce(
    (s, r) => s + r.paye,
    0
  );
  const enRetard = DEMO_REPAYMENTS.filter(r => r.statut !== 'payee').length;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Remboursements</h1>
        <p className="mt-1 text-sm text-slate-500">
          Échéances, imputation exacte et intérêts de retard (US-C-29 → 33).
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Encaissé (mois)" value={recouvre.toLocaleString('fr-FR') + ' FCFA'} />
        <StatCard label="Échéances en retard" value={String(enRetard)} />
        <StatCard label="Intérêts de retard (mois)" value="9 000 FCFA" />
        <StatCard label="Taux de recouvrement" value="94,2 %" />
      </div>

      <Card title="Échéances par contrat">
        <DataTable columns={columns} data={DEMO_REPAYMENTS} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
