// Recouvrement (SC-BO-32/33 — Sprint 7–8 + 14–15) : file des impayés avec
// ancienneté, plan d'action J+1 → J+90, score indicatif (US-O-24/25, US-C-37/38),
// contentieux (US-O-26/29/30), radiation (US-O-31/32) et KPIs PAR 30/90.
// Données de démonstration — branchement sur /api/v1/collections/*.
'use client';

import { Badge, Card, DataTable, StatCard, Tabs, type Column } from '../../../components/ui';

// ---------------------------------------------------------------------------
// File des impayés (SC-BO-32 — US-O-24/25, US-C-37/38)
// ---------------------------------------------------------------------------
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

const arrearColumns: Column<Arrear>[] = [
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

// ---------------------------------------------------------------------------
// Contentieux (SC-BO-33 — US-O-26/29/30)
// ---------------------------------------------------------------------------
interface LitigationRow {
  ref: string;
  client: string;
  contrat: string;
  anciennete: string;
  statut: string;
  frais: number;
  prochaineEtape: string;
}

const DEMO_LITIGATION: LitigationRow[] = [
  { ref: 'LIT-2026-012', client: 'Modou Kane', contrat: 'CT-2025-090', anciennete: 'J+52', statut: 'avec_huissier', frais: 45_000, prochaineEtape: 'Audience — 18/08' },
  { ref: 'LIT-2026-008', client: 'Seydou Niang', contrat: 'CT-2025-104', anciennete: 'J+41', statut: 'ouvert', frais: 15_000, prochaineEtape: 'Mise en demeure' },
  { ref: 'LIT-2026-003', client: 'Khady Gueye', contrat: 'CT-2025-077', anciennete: 'J+33', statut: 'audience', frais: 68_000, prochaineEtape: 'Décision — 25/08' },
];

const litigationColumns: Column<LitigationRow>[] = [
  { key: 'ref', header: 'Dossier', render: row => row.ref },
  { key: 'client', header: 'Client', render: row => row.client },
  { key: 'contrat', header: 'Contrat', render: row => row.contrat },
  { key: 'anciennete', header: 'Ancienneté', render: row => <Badge tone="danger">{row.anciennete}</Badge> },
  {
    key: 'statut',
    header: 'Statut',
    render: row =>
      row.statut === 'avec_huissier' ? (
        <Badge tone="danger">Avec huissier</Badge>
      ) : row.statut === 'audience' ? (
        <Badge tone="warning">Audience</Badge>
      ) : (
        <Badge tone="neutral">Ouvert</Badge>
      ),
  },
  { key: 'frais', header: 'Frais', render: row => row.frais.toLocaleString('fr-FR') + ' FCFA' },
  { key: 'prochaineEtape', header: 'Prochaine étape', render: row => row.prochaineEtape },
];

// ---------------------------------------------------------------------------
// Radiation (SC-BO-34 — US-O-31/32)
// ---------------------------------------------------------------------------
interface WriteOffRow {
  ref: string;
  client: string;
  contrat: string;
  montant: number;
  statut: string;
  recouvert: number;
  motif: string;
}

const DEMO_WRITEOFFS: WriteOffRow[] = [
  { ref: 'RAD-2026-003', client: 'Seydou Niang', contrat: 'CT-2025-104', montant: 412_000, statut: 'validee', recouvert: 50_000, motif: 'Client insolvable — 2e passage en contentieux' },
  { ref: 'RAD-2026-001', client: 'Fanta Sarr', contrat: 'CT-2024-031', montant: 96_400, statut: 'proposee', recouvert: 0, motif: 'Décès — dossier succession en cours' },
];

const writeOffColumns: Column<WriteOffRow>[] = [
  { key: 'ref', header: 'Radiation', render: row => row.ref },
  { key: 'client', header: 'Client', render: row => row.client },
  { key: 'contrat', header: 'Contrat', render: row => row.contrat },
  { key: 'montant', header: 'Montant', render: row => row.montant.toLocaleString('fr-FR') + ' FCFA' },
  {
    key: 'statut',
    header: 'Statut',
    render: row => (row.statut === 'validee' ? <Badge tone="success">Validée</Badge> : <Badge tone="warning">Proposée</Badge>),
  },
  {
    key: 'recouvert',
    header: 'Recouvré après',
    render: row => (row.recouvert > 0 ? <Badge tone="success">{row.recouvert.toLocaleString('fr-FR') + ' FCFA'}</Badge> : <span className="text-slate-400">—</span>),
  },
  { key: 'motif', header: 'Motif', render: row => <span className="text-slate-600">{row.motif}</span> },
];

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default function RecouvrementPage() {
  const total = DEMO_ARREARS.reduce((s, a) => s + a.montant, 0);
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Recouvrement
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          File des impayés, escalade J+1 → J+90, contentieux, radiation et KPIs PAR 30/90
          (US-O-24 → 32, US-C-37/38).
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Dossiers en impayé" value={String(DEMO_ARREARS.length)} />
        <StatCard label="Encours impayé" value={total.toLocaleString('fr-FR') + ' FCFA'} />
        <StatCard label="PAR 30" value="3,2 %" tone="success" />
        <StatCard label="PAR 90" value="0,8 %" tone="success" />
      </div>

      <Card title="Recouvrement — Sprint 7-8 & 14-15">
        <Tabs
          ariaLabel="Recouvrement"
          tabs={[
            {
              id: 'impayes',
              label: 'File des impayés',
              badge: DEMO_ARREARS.length,
              content: <DataTable columns={arrearColumns} data={DEMO_ARREARS} rowKey={r => r.id} />,
            },
            {
              id: 'contentieux',
              label: 'Contentieux',
              badge: DEMO_LITIGATION.length,
              content: (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <StatCard label="Dossiers ouverts" value={String(DEMO_LITIGATION.length)} />
                    <StatCard label="Frais imputés (mois)" value="128 000 FCFA" />
                    <StatCard label="Garanties réalisées" value="1" />
                    <StatCard label="Taux de recouvrement contentieux" value="38 %" tone="warning" />
                  </div>
                  <DataTable columns={litigationColumns} data={DEMO_LITIGATION} rowKey={r => r.ref} />
                </div>
              ),
            },
            {
              id: 'radiations',
              label: 'Radiations',
              content: (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <StatCard label="Propositions (mois)" value="1" />
                    <StatCard label="Validées (double validation)" value="1" tone="success" />
                    <StatCard label="Recouvré après radiation" value="50 000 FCFA" />
                    <StatCard label="Créances hors bilan" value="508 400 FCFA" tone="warning" />
                  </div>
                  <DataTable columns={writeOffColumns} data={DEMO_WRITEOFFS} rowKey={r => r.ref} />
                </div>
              ),
            },
            {
              id: 'kpis',
              label: 'KPIs recouvrement',
              content: (
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <StatCard label="PAR 30" value="3,2 %" tone="success" />
                  <StatCard label="PAR 90" value="0,8 %" tone="success" />
                  <StatCard label="Âge moyen impayé" value="12 jours" />
                  <StatCard label="Taux de recouvrement" value="94,5 %" />
                </div>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
