// Recouvrement (SC-BO-32/33 — Sprint 7–8) : file des impayés avec ancienneté,
// plan d'action J+1 → J+90 et score indicatif de recouvrabilité (US-O-24/25,
// US-C-37/38). Données de démonstration — branchement sur GET /collections/arrears.
'use client';

import { Badge, Card, DataTable, StatCard, type Column } from '../../../components/ui';

interface Arrear {
  id: string;
  contractNo: string;
  client: string;
  anciennete: string;
  montant: number;
  prochaineAction: string;
  echeanceAction: string;
  score: number;
  statut: string;
}

const DEMO_ARREARS: Arrear[] = [
  {
    id: 'A-1',
    contractNo: 'CT-2026-004',
    client: 'Ousmane Ba',
    anciennete: 'J+15',
    montant: 116_600,
    prochaineAction: 'Visite terrain',
    echeanceAction: 'Aujourd’hui',
    score: 55,
    statut: 'sous_surveillance',
  },
  {
    id: 'A-2',
    contractNo: 'CT-2025-118',
    client: 'Aminata Sow',
    anciennete: 'J+8',
    montant: 92_400,
    prochaineAction: 'Lettre de relance',
    echeanceAction: 'Demain',
    score: 72,
    statut: 'sous_surveillance',
  },
  {
    id: 'A-3',
    contractNo: 'CT-2025-090',
    client: 'Modou Kane',
    anciennete: 'J+35',
    montant: 210_000,
    prochaineAction: 'Contentieux',
    echeanceAction: 'Passée',
    score: 18,
    statut: 'douteuse',
  },
];

const columns: Column<Arrear>[] = [
  { key: 'contractNo', header: 'Contrat', render: row => row.contractNo },
  { key: 'client', header: 'Client', render: row => row.client },
  {
    key: 'anciennete',
    header: 'Ancienneté',
    render: row => <Badge tone={row.anciennete.includes('35') ? 'danger' : 'warning'}>{row.anciennete}</Badge>,
  },
  {
    key: 'montant',
    header: 'Montant dû',
    render: row => row.montant.toLocaleString('fr-FR') + ' FCFA',
  },
  { key: 'prochaineAction', header: 'Prochaine action', render: row => row.prochaineAction },
  { key: 'echeanceAction', header: 'Échéance action', render: row => row.echeanceAction },
  {
    key: 'score',
    header: 'Score (indicatif)',
    render: row => (
      <div className="flex items-center gap-2">
        <div className="h-2 w-16 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full ${
              row.score >= 60 ? 'bg-emerald-500' : row.score >= 40 ? 'bg-amber-500' : 'bg-rose-500'
            }`}
            style={{ width: `${row.score}%` }}
          />
        </div>
        <span className="text-sm text-slate-600">{row.score}</span>
      </div>
    ),
  },
  {
    key: 'statut',
    header: 'Statut',
    render: row => (
      <Badge tone={row.statut === 'douteuse' ? 'danger' : 'warning'}>
        {row.statut === 'douteuse' ? 'Douteuse' : 'Sous surveillance'}
      </Badge>
    ),
  },
];

export default function RecouvrementPage() {
  const total = DEMO_ARREARS.reduce((s, a) => s + a.montant, 0);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Recouvrement</h1>
        <p className="mt-1 text-sm text-slate-500">
          File des impayés — plan d’escalade J+1 → J+90 et priorisation (US-O-24/25, US-C-37/38).
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Dossiers en impayé" value={String(DEMO_ARREARS.length)} />
        <StatCard label="Encours impayé" value={total.toLocaleString('fr-FR') + ' FCFA'} />
        <StatCard label="PAR 30" value="3,2 %" />
        <StatCard label="Score moyen" value="48 / 100" />
      </div>

      <Card title="File des impayés">
        <DataTable columns={columns} data={DEMO_ARREARS} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
