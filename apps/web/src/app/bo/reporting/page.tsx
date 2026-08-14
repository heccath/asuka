// Reporting (SC-BO-34 → 36 — Sprint 14–15) : KPIs portefeuille, rapport
// consolidé siège multi-agences, rapport réglementaire LCB-FT, performance
// sociale et rapports programmés (US-O-33 → 36, reporting.md §3-8).
// Données de démonstration — branchement sur /api/v1/reporting/*.
'use client';

import { Badge, Card, DataTable, StatCard, Tabs, type Column } from '../../../components/ui';

// ---------------------------------------------------------------------------
// KPIs portefeuille (SC-BO-34 — US-O-33)
// ---------------------------------------------------------------------------
interface KpiRow {
  famille: string;
  indicateur: string;
  valeur: string;
  cible: string;
}

const DEMO_KPIS: KpiRow[] = [
  { famille: 'Portefeuille', indicateur: 'Encours', valeur: '48 750 000 FCFA', cible: '—' },
  { famille: 'Portefeuille', indicateur: 'Crédits actifs', valeur: '342', cible: '—' },
  { famille: 'Portefeuille', indicateur: 'Décaissements (mois)', valeur: '6 200 000 FCFA', cible: '—' },
  { famille: 'Qualité', indicateur: 'PAR 30', valeur: '3,2 %', cible: '≤ 5 %' },
  { famille: 'Qualité', indicateur: 'PAR 90', valeur: '0,8 %', cible: '≤ 2 %' },
  { famille: 'Qualité', indicateur: 'Taux de recouvrement', valeur: '94,5 %', cible: '≥ 95 %' },
  { famille: 'Épargne', indicateur: 'Encours d’épargne', valeur: '21 300 000 FCFA', cible: '—' },
  { famille: 'Épargne', indicateur: 'Taux de mobilisation', valeur: '30,4 %', cible: '—' },
  { famille: 'Rentabilité', indicateur: 'Rendement du portefeuille', valeur: '26,8 %', cible: '≥ 25 %' },
  { famille: 'Efficience', indicateur: 'Autosuffisance opérationnelle', valeur: '112 %', cible: '≥ 100 %' },
];

const kpiColumns: Column<KpiRow>[] = [
  { key: 'famille', header: 'Famille', render: row => row.famille },
  { key: 'indicateur', header: 'Indicateur', render: row => row.indicateur },
  { key: 'valeur', header: 'Valeur', render: row => row.valeur },
  {
    key: 'cible',
    header: 'Cible',
    render: row => (row.cible === '—' ? <span className="text-slate-400">—</span> : <Badge tone="success">{row.cible}</Badge>),
  },
];

// ---------------------------------------------------------------------------
// Rapport consolidé siège (SC-BO-35 — reporting.md §9-5)
// ---------------------------------------------------------------------------
interface BranchRow {
  agence: string;
  encours: number;
  epargne: number;
  fluxCaisse: number;
  encoursClient: number;
  clients: number;
}

const DEMO_BRANCHES: BranchRow[] = [
  { agence: 'Siège — Dakar', encours: 18_400_000, epargne: 9_200_000, fluxCaisse: 4_100_000, encoursClient: 92_000, clients: 200 },
  { agence: 'Agence Pikine', encours: 12_300_000, epargne: 5_400_000, fluxCaisse: 3_600_000, encoursClient: 118_000, clients: 104 },
  { agence: 'Agence Rufisque', encours: 9_850_000, epargne: 4_100_000, fluxCaisse: 2_900_000, encoursClient: 141_000, clients: 70 },
  { agence: 'Point de service Thiès', encours: 8_200_000, epargne: 2_600_000, fluxCaisse: 1_800_000, encoursClient: 178_000, clients: 46 },
];

const branchColumns: Column<BranchRow>[] = [
  { key: 'agence', header: 'Structure', render: row => row.agence },
  { key: 'encours', header: 'Encours', render: row => row.encours.toLocaleString('fr-FR') + ' FCFA' },
  { key: 'epargne', header: 'Épargne', render: row => row.epargne.toLocaleString('fr-FR') + ' FCFA' },
  { key: 'fluxCaisse', header: 'Flux caisse (mois)', render: row => row.fluxCaisse.toLocaleString('fr-FR') + ' FCFA' },
  {
    key: 'encoursClient',
    header: 'Encours / client',
    render: row => (
      <Badge tone={row.encoursClient > 150_000 ? 'danger' : row.encoursClient > 120_000 ? 'warning' : 'success'}>
        {row.encoursClient.toLocaleString('fr-FR') + ' FCFA'}
      </Badge>
    ),
  },
  { key: 'clients', header: 'Clients actifs', render: row => row.clients },
];

// ---------------------------------------------------------------------------
// LCB-FT (SC-BO-36 — US-O-35)
// ---------------------------------------------------------------------------
interface AmlRow {
  ref: string;
  client: string;
  type: string;
  statut: string;
  levee: string;
}

const DEMO_AML: AmlRow[] = [
  { ref: 'AL-2026-041', client: 'Ibrahima Ndiaye', type: 'Fractionnement', statut: 'ouverte', levee: 'À analyser' },
  { ref: 'AL-2026-038', client: 'Société TTC SARL', type: 'Opération anormale', statut: 'declaree', levee: 'CENTIF — 02/08' },
  { ref: 'AL-2026-030', client: 'Awa Cissé', type: 'PPE', statut: 'cloturee', levee: 'Vigilance renforcée' },
  { ref: 'AL-2026-025', client: 'Moussa Fall', type: 'Gel des avoirs', statut: 'cloturee', levee: 'Mainlevée — 15/07' },
];

const amlColumns: Column<AmlRow>[] = [
  { key: 'ref', header: 'Référence', render: row => row.ref },
  { key: 'client', header: 'Client', render: row => row.client },
  { key: 'type', header: 'Type d’alerte', render: row => row.type },
  {
    key: 'statut',
    header: 'Statut',
    render: row =>
      row.statut === 'ouverte' ? (
        <Badge tone="danger">Ouverte</Badge>
      ) : row.statut === 'declaree' ? (
        <Badge tone="warning">Déclarée</Badge>
      ) : (
        <Badge tone="success">Clôturée</Badge>
      ),
  },
  { key: 'levee', header: 'Suivi', render: row => row.levee },
];

// ---------------------------------------------------------------------------
// Rapports programmés (SC-BO-37 — reporting.md §6)
// ---------------------------------------------------------------------------
interface ReportDefRow {
  nom: string;
  type: string;
  periodicite: string;
  destinataires: string;
  dernierRun: string;
  statut: string;
}

const DEMO_DEFS: ReportDefRow[] = [
  { nom: 'Consolidé mensuel siège', type: 'consolide', periodicite: 'Mensuel', destinataires: 'DG, DAF', dernierRun: '01/08/2026', statut: 'ok' },
  { nom: 'Déclaration LCB-FT', type: 'reglementaire', periodicite: 'Hebdomadaire', destinataires: 'Responsable conformité', dernierRun: '08/08/2026', statut: 'ok' },
  { nom: 'KPIs qualité de portefeuille', type: 'kpi', periodicite: 'Quotidien', destinataires: 'Chefs d’agence', dernierRun: '12/08/2026', statut: 'ok' },
  { nom: 'Rapport social trimestriel', type: 'social', periodicite: 'Trimestriel', destinataires: 'Direction', dernierRun: '30/06/2026', statut: 'en_retard' },
];

const defColumns: Column<ReportDefRow>[] = [
  { key: 'nom', header: 'Rapport', render: row => row.nom },
  {
    key: 'type',
    header: 'Type',
    render: row => (
      <Badge tone={row.type === 'reglementaire' ? 'danger' : row.type === 'consolide' ? 'brand' : 'neutral'}>
        {row.type === 'reglementaire' ? 'Réglementaire' : row.type === 'consolide' ? 'Consolidé' : row.type === 'social' ? 'Social' : 'KPI'}
      </Badge>
    ),
  },
  { key: 'periodicite', header: 'Périodicité', render: row => row.periodicite },
  { key: 'destinataires', header: 'Destinataires', render: row => row.destinataires },
  { key: 'dernierRun', header: 'Dernier run', render: row => row.dernierRun },
  {
    key: 'statut',
    header: 'Statut',
    render: row => (row.statut === 'ok' ? <Badge tone="success">À jour</Badge> : <Badge tone="warning">En retard</Badge>),
  },
];

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default function ReportingPage() {
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Reporting
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Tour de contrôle du réseau : KPIs, consolidé siège multi-agences, LCB-FT, performance
          sociale et rapports programmés (US-O-33 → 36).
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Encours réseau" value="48,8 M FCFA" />
        <StatCard label="PAR 30" value="3,2 %" tone="success" />
        <StatCard label="Autosuffisance" value="112 %" tone="success" />
        <StatCard label="Alertes LCB-FT ouvertes" value="1" tone="warning" />
      </div>

      <Card title="Reporting — Sprint 14-15">
        <Tabs
          ariaLabel="Reporting"
          tabs={[
            {
              id: 'kpis',
              label: 'KPIs portefeuille',
              content: (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <StatCard label="Encours" value="48 750 000 FCFA" />
                    <StatCard label="Crédits actifs" value="342" />
                    <StatCard label="PAR 30" value="3,2 %" tone="success" />
                    <StatCard label="Taux de recouvrement" value="94,5 %" />
                  </div>
                  <DataTable columns={kpiColumns} data={DEMO_KPIS} rowKey={r => r.famille + r.indicateur} />
                </div>
              ),
            },
            {
              id: 'consolide',
              label: 'Consolidé siège',
              badge: 4,
              content: (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <StatCard label="Total encours" value="48,75 M FCFA" />
                    <StatCard label="Total épargne" value="21,3 M FCFA" />
                    <StatCard label="Flux caisse (mois)" value="12,4 M FCFA" />
                    <StatCard label="Écart encours/client" value="1,9×" tone="warning" />
                  </div>
                  <DataTable columns={branchColumns} data={DEMO_BRANCHES} rowKey={r => r.agence} />
                </div>
              ),
            },
            {
              id: 'lcbft',
              label: 'LCB-FT',
              badge: 1,
              content: (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <StatCard label="Alertes ouvertes" value="1" tone="warning" />
                    <StatCard label="Déclarations (mois)" value="3" />
                    <StatCard label="Clients gelés" value="1" tone="danger" />
                    <StatCard label="Vigilance renforcée" value="2" />
                  </div>
                  <DataTable columns={amlColumns} data={DEMO_AML} rowKey={r => r.ref} />
                </div>
              ),
            },
            {
              id: 'social',
              label: 'Performance sociale',
              content: (
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <StatCard label="Clients actifs" value="420" />
                  <StatCard label="Couverture KYC" value="98 %" tone="success" />
                  <StatCard label="Clients via guichet" value="78 %" />
                  <StatCard label="Réclamations (mois)" value="6" />
                </div>
              ),
            },
            {
              id: 'programmes',
              label: 'Rapports programmés',
              content: <DataTable columns={defColumns} data={DEMO_DEFS} rowKey={r => r.nom} />,
            },
          ]}
        />
      </Card>
    </div>
  );
}
