// Comptabilité (SC-BO-24 → 27, 29 — Sprint 10–11) : journal des écritures,
// balance générale, saisie manuelle, rapprochement bancaire et états
// financiers (US-O-14 → 18, 21). Données de démonstration en socle —
// branchement sur /api/v1/accounting/* avec l'auth réelle.
'use client';

import { Badge, Card, DataTable, StatCard, Tabs, type Column } from '../../../components/ui';

// ---------------------------------------------------------------------------
// Journal (SC-BO-24 — US-O-14)
// ---------------------------------------------------------------------------
interface JournalRow {
  id: string;
  entryNo: string;
  date: string;
  journal: string;
  source: string;
  debit: number;
  credit: number;
  statut: string;
}

const DEMO_JOURNAL: JournalRow[] = [
  {
    id: 'EC-1',
    entryNo: 'EC-caisse-20260812-0001',
    date: '12 août 2026',
    journal: 'Caisse',
    source: 'Remboursement CT-2026-001',
    debit: 120_000,
    credit: 0,
    statut: 'validee',
  },
  {
    id: 'EC-2',
    entryNo: 'EC-caisse-20260812-0002',
    date: '12 août 2026',
    journal: 'Caisse',
    source: 'Dépôt épargne EPG-0098',
    debit: 25_000,
    credit: 0,
    statut: 'validee',
  },
  {
    id: 'EC-3',
    entryNo: 'EC-banque-20260811-0001',
    date: '11 août 2026',
    journal: 'Banque',
    source: 'Dépôt banque — Caisse agence',
    debit: 0,
    credit: 600_000,
    statut: 'validee',
  },
  {
    id: 'EC-4',
    entryNo: 'EC-caisse-20260811-0007',
    date: '11 août 2026',
    journal: 'Caisse',
    source: 'Décaissement crédit CT-2026-005',
    debit: 0,
    credit: 485_000,
    statut: 'validee',
  },
  {
    id: 'EC-5',
    entryNo: 'EC-od-20260810-0003',
    date: '10 août 2026',
    journal: 'Opérations diverses',
    source: 'Régularisation amortissement',
    debit: 12_000,
    credit: 12_000,
    statut: 'brouillon',
  },
];

const journalColumns: Column<JournalRow>[] = [
  { key: 'entryNo', header: 'Pièce', render: row => row.entryNo },
  { key: 'date', header: 'Date', render: row => row.date },
  { key: 'journal', header: 'Journal', render: row => row.journal },
  { key: 'source', header: 'Opération source', render: row => row.source },
  {
    key: 'debit',
    header: 'Débit',
    render: row => (row.debit > 0 ? row.debit.toLocaleString('fr-FR') + ' FCFA' : '—'),
  },
  {
    key: 'credit',
    header: 'Crédit',
    render: row => (row.credit > 0 ? row.credit.toLocaleString('fr-FR') + ' FCFA' : '—'),
  },
  {
    key: 'statut',
    header: 'Statut',
    render: row =>
      row.statut === 'validee' ? (
        <Badge tone="success">Validée</Badge>
      ) : (
        <Badge tone="warning">Brouillon</Badge>
      ),
  },
];

// ---------------------------------------------------------------------------
// Balance (SC-BO-25 — US-O-17)
// ---------------------------------------------------------------------------
interface BalanceRow {
  code: string;
  label: string;
  debit: number;
  credit: number;
  soldeDeb: number;
  soldeCred: number;
}

const DEMO_BALANCE: BalanceRow[] = [
  { code: '411000', label: 'Clients — crédits en cours', debit: 8_450_000, credit: 3_200_000, soldeDeb: 5_250_000, soldeCred: 0 },
  { code: '416000', label: 'Clients créditeurs — épargne', debit: 0, credit: 4_180_000, soldeDeb: 0, soldeCred: 4_180_000 },
  { code: '471000', label: "Comptes d'attente / transitoires", debit: 210_000, credit: 95_000, soldeDeb: 115_000, soldeCred: 0 },
  { code: '521000', label: 'Banques — comptes à vue', debit: 3_940_000, credit: 600_000, soldeDeb: 3_340_000, soldeCred: 0 },
  { code: '532000', label: 'Caisse — agences', debit: 1_925_000, credit: 1_100_000, soldeDeb: 825_000, soldeCred: 0 },
  { code: '661000', label: 'Intérêts servis sur épargne', debit: 48_000, credit: 0, soldeDeb: 48_000, soldeCred: 0 },
  { code: '761000', label: 'Intérêts et produits assimilés — crédits', debit: 0, credit: 1_380_000, soldeDeb: 0, soldeCred: 1_380_000 },
  { code: '763000', label: 'Frais de dossier et pénalités', debit: 0, credit: 265_000, soldeDeb: 0, soldeCred: 265_000 },
];

const balanceColumns: Column<BalanceRow>[] = [
  { key: 'code', header: 'Compte', render: row => <span className="font-mono text-sm">{row.code}</span> },
  { key: 'label', header: 'Intitulé', render: row => row.label },
  { key: 'debit', header: 'Total débit', render: row => row.debit.toLocaleString('fr-FR') },
  { key: 'credit', header: 'Total crédit', render: row => row.credit.toLocaleString('fr-FR') },
  {
    key: 'soldeDeb',
    header: 'Solde débiteur',
    render: row => (row.soldeDeb > 0 ? row.soldeDeb.toLocaleString('fr-FR') : '—'),
  },
  {
    key: 'soldeCred',
    header: 'Solde créditeur',
    render: row => (row.soldeCred > 0 ? row.soldeCred.toLocaleString('fr-FR') : '—'),
  },
];

// ---------------------------------------------------------------------------
// Saisie manuelle (US-O-16)
// ---------------------------------------------------------------------------
const MANUAL_ROWS: { code: string; label: string }[] = [
  { code: '661000', label: 'Intérêts servis sur épargne' },
  { code: '471000', label: "Comptes d'attente / transitoires" },
  { code: '641000', label: 'Rémunérations du personnel' },
  { code: '681000', label: 'Dotations aux amortissements' },
];

// ---------------------------------------------------------------------------
// Rapprochement (SC-BO-27 — US-O-18)
// ---------------------------------------------------------------------------
interface ReconRow {
  date: string;
  label: string;
  montant: number;
  sens: 'débit' | 'crédit';
  statut: string;
}

const DEMO_RECON: ReconRow[] = [
  { date: '01 août 2026', label: 'Dépôt espèces caisse agence', montant: 600_000, sens: 'crédit', statut: 'lettre' },
  { date: '05 août 2026', label: 'Frais bancaires', montant: 4_500, sens: 'débit', statut: 'ecart' },
  { date: '09 août 2026', label: 'Virement client CT-2026-003', montant: 90_000, sens: 'crédit', statut: 'lettre' },
  { date: '11 août 2026', label: 'Règlement mobile money (transit)', montant: 25_000, sens: 'crédit', statut: 'en_attente' },
];

const reconColumns: Column<ReconRow>[] = [
  { key: 'date', header: 'Date', render: row => row.date },
  { key: 'label', header: 'Libellé', render: row => row.label },
  {
    key: 'montant',
    header: 'Montant',
    render: row => (row.sens === 'crédit' ? '+' : '−') + row.montant.toLocaleString('fr-FR') + ' FCFA',
  },
  {
    key: 'statut',
    header: 'Lettrage',
    render: row =>
      row.statut === 'lettre' ? (
        <Badge tone="success">Letté</Badge>
      ) : row.statut === 'ecart' ? (
        <Badge tone="danger">Écart à justifier</Badge>
      ) : (
        <Badge tone="warning">En attente</Badge>
      ),
  },
];

// ---------------------------------------------------------------------------
// États financiers (SC-BO-29 — US-O-21)
// ---------------------------------------------------------------------------
export default function ComptabilitePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Comptabilité</h1>
        <p className="mt-1 text-sm text-slate-500">
          Écritures automatiques, journaux, balance et rapprochement bancaire (US-O-14 → 18, 21).
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Pièces du jour" value="18" />
        <StatCard label="Balance" value="Équilibrée" tone="success" />
        <StatCard label="Écarts banque" value="1 à justifier" tone="warning" />
        <StatCard label="Résultat du mois" value="+ 1 115 000 FCFA" />
      </div>

      <Card title="Module comptabilité — Sprint 10-11">
        <Tabs
          ariaLabel="Comptabilité"
          tabs={[
            {
              id: 'journal',
              label: 'Journal',
              content: (
                <div className="space-y-4">
                  <DataTable columns={journalColumns} data={DEMO_JOURNAL} rowKey={r => r.id} />
                </div>
              ),
            },
            {
              id: 'balance',
              label: 'Balance',
              content: (
                <div className="space-y-4">
                  <DataTable columns={balanceColumns} data={DEMO_BALANCE} rowKey={r => r.code} />
                  <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-4 py-3">
                    <p className="text-sm font-medium text-emerald-800">
                      ✓ Balance équilibrée — total débit = total crédit
                    </p>
                    <p className="font-mono text-sm text-emerald-800">14 573 000 FCFA</p>
                  </div>
                </div>
              ),
            },
            {
              id: 'saisie',
              label: 'Saisie manuelle',
              content: (
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="space-y-3">
                    <p className="text-sm text-slate-500">
                      Régularisations, amortissements et cessions (US-O-16) — brouillon
                      contrôlé (équilibre) puis validation comptable.
                    </p>
                    <select className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-primary-500 focus:outline-none">
                      <option>Journal des opérations diverses</option>
                      <option>Journal de banque</option>
                      <option>Journal de caisse</option>
                    </select>
                    <div className="space-y-2">
                      {MANUAL_ROWS.map(r => (
                        <div
                          key={r.code}
                          className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2"
                        >
                          <span className="w-24 font-mono text-sm text-slate-600">{r.code}</span>
                          <span className="flex-1 text-sm">{r.label}</span>
                          <input
                            type="number"
                            placeholder="0"
                            className="w-28 rounded-md border border-slate-300 px-2 py-1 text-right text-sm focus:border-primary-500 focus:outline-none"
                          />
                          <select className="rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-primary-500 focus:outline-none">
                            <option>Débit</option>
                            <option>Crédit</option>
                          </select>
                        </div>
                      ))}
                    </div>
                    <button className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700">
                      Créer le brouillon (contrôle d&apos;équilibre)
                    </button>
                  </div>
                  <Card title="Contrôles (US-O-16)">
                    <ul className="space-y-2 text-sm text-slate-600">
                      <li>• Somme des débits = somme des crédits (sinon refus)</li>
                      <li>• Statut « brouillon » tant que non validée</li>
                      <li>• Validation par le comptable / chef comptable</li>
                      <li>• Toute correction passe par une contre-passation (US-O-15)</li>
                    </ul>
                  </Card>
                </div>
              ),
            },
            {
              id: 'rapprochement',
              label: 'Rapprochement',
              content: (
                <div className="space-y-4">
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-800">
                        Relevé BQ-0001 — 01 au 31 août 2026
                      </p>
                      <p className="text-sm text-slate-500">
                        Solde banque 3 340 000 FCFA · Relevé 3 314 500 FCFA
                      </p>
                    </div>
                    <button className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50">
                      Import CSV (date;libellé;montant;réf)
                    </button>
                  </div>
                  <DataTable columns={reconColumns} data={DEMO_RECON} rowKey={r => r.date + r.label} />
                </div>
              ),
            },
            {
              id: 'etats',
              label: 'États financiers',
              content: (
                <div className="grid gap-6 lg:grid-cols-2">
                  <Card title="Bilan (cumul au 31 août 2026)">
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Actif</span>
                        <span className="font-semibold text-slate-800">9 530 000 FCFA</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Passif</span>
                        <span className="font-semibold text-slate-800">9 530 000 FCFA</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-2">
                        <span className="font-medium text-slate-700">Équilibre</span>
                        <span className="font-medium text-emerald-600">✓ 0 FCFA</span>
                      </div>
                    </div>
                  </Card>
                  <Card title="Compte de résultat (août 2026)">
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Produits (intérêts, frais…)</span>
                        <span className="font-semibold text-slate-800">1 645 000 FCFA</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Charges (intérêts servis, provisions…)</span>
                        <span className="font-semibold text-slate-800">− 530 000 FCFA</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-2">
                        <span className="font-medium text-slate-700">Résultat</span>
                        <span className="font-medium text-emerald-600">+ 1 115 000 FCFA</span>
                      </div>
                    </div>
                  </Card>
                  <div className="lg:col-span-2">
                    <button className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50">
                      ⬇ Export FEC (CSV normalisé — cabinets comptables)
                    </button>
                  </div>
                </div>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
