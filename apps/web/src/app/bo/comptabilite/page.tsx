// Comptabilité (SC-BO-24 → 27, 29 — Sprint 10–11) : journal des écritures,
// balance générale, saisie manuelle, rapprochement bancaire et états
// financiers (US-O-14 → 18, 21). Données de démonstration en socle —
// branchement sur /api/v1/accounting/* avec l'auth réelle.
'use client';

import { useState } from 'react';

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
// Clôtures (SC-BO-28 — US-O-19/20)
// ---------------------------------------------------------------------------
interface PeriodRow {
  year: number;
  month: string;
  status: string;
  detail: string;
}

const DEMO_PERIODS: PeriodRow[] = [
  { year: 2026, month: 'Août', status: 'ouverte', detail: 'Période courante' },
  { year: 2026, month: 'Juillet', status: 'cloturee', detail: 'Clôturée le 31/07' },
  { year: 2026, month: 'Juin', status: 'cloturee', detail: 'Clôturée le 30/06' },
  { year: 2025, month: 'Annuel', status: 'verrouillee', detail: 'Exercice 2025 — à-nouveaux générés' },
];

const periodColumns: Column<PeriodRow>[] = [
  { key: 'year', header: 'Exercice', render: row => row.year },
  { key: 'month', header: 'Période', render: row => row.month },
  {
    key: 'status',
    header: 'Statut',
    render: row =>
      row.status === 'cloturee' ? (
        <Badge tone="success">Clôturée</Badge>
      ) : row.status === 'verrouillee' ? (
        <Badge tone="danger">Verrouillée</Badge>
      ) : (
        <Badge tone="warning">Ouverte</Badge>
      ),
  },
  { key: 'detail', header: 'Détail', render: row => row.detail },
];

// ---------------------------------------------------------------------------
// Immobilisations (SC-BO-30 — US-O-22)
// ---------------------------------------------------------------------------
interface AssetRow {
  name: string;
  value: number;
  mode: string;
  usefulLife: string;
  vnc: number;
  status: string;
}

const DEMO_ASSETS: AssetRow[] = [
  { name: 'Camion livraison', value: 12_000_000, mode: 'Linéaire', usefulLife: '60 mois', vnc: 10_200_000, status: 'en_service' },
  { name: 'Ordinateurs agence', value: 2_400_000, mode: 'Linéaire', usefulLife: '36 mois', vnc: 1_600_000, status: 'en_service' },
  { name: 'Moto agent mobile', value: 1_800_000, mode: 'Dégressif', usefulLife: '48 mois', vnc: 1_050_000, status: 'en_service' },
  { name: 'Scanner KYC', value: 350_000, mode: 'Linéaire', usefulLife: '24 mois', vnc: 0, status: 'cede' },
];

const assetColumns: Column<AssetRow>[] = [
  { key: 'name', header: 'Immobilisation', render: row => row.name },
  { key: 'value', header: 'Valeur brute', render: row => row.value.toLocaleString('fr-FR') + ' FCFA' },
  { key: 'mode', header: 'Mode', render: row => row.mode },
  { key: 'usefulLife', header: 'Durée', render: row => row.usefulLife },
  { key: 'vnc', header: 'VNC', render: row => row.vnc.toLocaleString('fr-FR') + ' FCFA' },
  {
    key: 'status',
    header: 'Statut',
    render: row => (row.status === 'cede' ? <Badge tone="danger">Cédé</Badge> : <Badge tone="success">En service</Badge>),
  },
];

// ---------------------------------------------------------------------------
// Provisions (SC-BO-31 — US-O-23)
// ---------------------------------------------------------------------------
interface ProvisionRow {
  category: string;
  base: number;
  rate: string;
  amount: number;
  status: string;
}

const DEMO_PROVISIONS: ProvisionRow[] = [
  { category: 'Saine (1 % forfaitaire)', base: 48_000_000, rate: '1 %', amount: 480_000, status: 'validee' },
  { category: 'Sous surveillance (J+1 → 30)', base: 3_200_000, rate: '10 %', amount: 320_000, status: 'validee' },
  { category: 'Douteuse (J+30 → 90)', base: 1_100_000, rate: '50 %', amount: 550_000, status: 'ajustee' },
  { category: 'Compromise (J+90 et +)', base: 420_000, rate: '100 %', amount: 420_000, status: 'calculee' },
];

const provisionColumns: Column<ProvisionRow>[] = [
  { key: 'category', header: 'Catégorie', render: row => row.category },
  { key: 'base', header: 'Capital restant dû', render: row => row.base.toLocaleString('fr-FR') + ' FCFA' },
  { key: 'rate', header: 'Taux', render: row => row.rate },
  { key: 'amount', header: 'Provision', render: row => row.amount.toLocaleString('fr-FR') + ' FCFA' },
  {
    key: 'status',
    header: 'Statut',
    render: row =>
      row.status === 'validee' ? (
        <Badge tone="success">Validée</Badge>
      ) : row.status === 'ajustee' ? (
        <Badge tone="warning">Ajustée</Badge>
      ) : (
        <Badge tone="danger">À valider</Badge>
      ),
  },
];

// ---------------------------------------------------------------------------
// États financiers (SC-BO-29 — US-O-21)
// ---------------------------------------------------------------------------
export default function ComptabilitePage() {
  const [brouillonCree, setBrouillonCree] = useState(false);
  const [csvImporte, setCsvImporte] = useState(false);
  const [clotureFaite, setClotureFaite] = useState(false);
  const [immobilisationAjoutee, setImmobilisationAjoutee] = useState(false);
  const [provisionsCalculees, setProvisionsCalculees] = useState(false);
  const [dotationValidee, setDotationValidee] = useState(false);
  const [fecExporte, setFecExporte] = useState(false);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Comptabilité</h1>
        <p className="mt-1 text-sm text-slate-500">
          Écritures automatiques, journaux, balance, rapprochement, clôtures, immobilisations et
          provisions (US-O-14 → 23).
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
                    <button
                      type="button"
                      onClick={() => setBrouillonCree(true)}
                      className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700"
                    >
                      Créer le brouillon (contrôle d&apos;équilibre)
                    </button>
                    {brouillonCree ? (
                      <p role="status" className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium">
                        Brouillon créé (BR-2026-014) — équilibre vérifié, en attente de validation.
                      </p>
                    ) : null}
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
                    <button
                      type="button"
                      onClick={() => setCsvImporte(true)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    >
                      Import CSV (date;libellé;montant;réf)
                    </button>
                    {csvImporte ? (
                      <p role="status" className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium">
                        Relevé BQ-0001 importé — 24 lignes lettrées automatiquement.
                      </p>
                    ) : null}
                  </div>
                  <DataTable columns={reconColumns} data={DEMO_RECON} rowKey={r => r.date + r.label} />
                </div>
              ),
            },
            {
              id: 'clotures',
              label: 'Clôtures',
              content: (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <StatCard label="Mois clôturés (2026)" value="7 / 12" />
                    <StatCard label="Dernière clôture" value="31/07/2026" tone="success" />
                    <StatCard label="Exercice verrouillé" value="2025" tone="danger" />
                    <StatCard label="Réouvertures" value="0" />
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-800">Clôture du mois d&apos;août 2026</p>
                      <p className="text-sm text-slate-500">
                        Préalables : provisions du mois validées · contrôles des comptes de transit
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setClotureFaite(true)}
                      className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700"
                    >
                      Clôturer août
                    </button>
                    {clotureFaite ? (
                      <p role="status" className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium">
                        Mois d&apos;août 2026 clôturé — écriture de clôture passée, comptes verrouillés.
                      </p>
                    ) : null}
                  </div>
                  <DataTable columns={periodColumns} data={DEMO_PERIODS} rowKey={r => r.year + r.month} />
                  <div className="rounded-lg bg-amber-50 px-4 py-3">
                    <p className="text-sm text-amber-800">
                      ℹ️ Régime souple (US-O-19) : toute réouverture exige un motif (traçabilité) et
                      une re-clôture. La clôture annuelle est irréversible (à-nouveaux générés).
                    </p>
                  </div>
                </div>
              ),
            },
            {
              id: 'immobilisations',
              label: 'Immobilisations',
              content: (
                <div className="space-y-4">
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-800">Amortissement mensuel automatique</p>
                      <p className="text-sm text-slate-500">
                        Linéaire ou dégressif UEMOA (×1,5 ≤ 4 ans · ×2 5-6 ans · ×2,5 &gt; 6 ans) —
                        dotation D 681 | C 281/283 (US-O-22)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setImmobilisationAjoutee(true)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    >
                      + Nouvelle immobilisation
                    </button>
                    {immobilisationAjoutee ? (
                      <p role="status" className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium">
                        Immobilisation enregistrée — plan d&apos;amortissement généré (linéaire).
                      </p>
                    ) : null}
                  </div>
                  <DataTable columns={assetColumns} data={DEMO_ASSETS} rowKey={r => r.name} />
                </div>
              ),
            },
            {
              id: 'provisions',
              label: 'Provisions',
              content: (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <StatCard label="Provision totale (août)" value="1 770 000 FCFA" />
                    <StatCard label="Portefeuille sain 1 %" value="480 000 FCFA" tone="success" />
                    <StatCard label="Créances compromises" value="420 000 FCFA" tone="danger" />
                    <StatCard label="Dotation du mois" value="+ 215 000 FCFA" tone="warning" />
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-800">Calcul du mois — août 2026</p>
                      <p className="text-sm text-slate-500">
                        Classement par ancienneté (capital restant dû) · taux ajustables avec
                        justification (US-O-23)
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setProvisionsCalculees(true)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                      >
                        Calculer
                      </button>
                      <button
                        type="button"
                        onClick={() => setDotationValidee(true)}
                        disabled={!provisionsCalculees}
                        className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Valider (dotation comptabilisée)
                      </button>
                    </div>
                    {provisionsCalculees && !dotationValidee ? (
                      <p role="status" className="bg-info-bg text-info rounded-lg px-3 py-2 text-sm font-medium">
                        Calcul terminé — dotation du mois : + 215 000 FCFA. Valider pour comptabiliser.
                      </p>
                    ) : null}
                    {dotationValidee ? (
                      <p role="status" className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium">
                        Dotation comptabilisée (D 681 | C 491) — écriture n° AC-2026-088.
                      </p>
                    ) : null}
                  </div>
                  <DataTable columns={provisionColumns} data={DEMO_PROVISIONS} rowKey={r => r.category} />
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
                    <button
                      type="button"
                      onClick={() => setFecExporte(true)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    >
                      ⬇ Export FEC (CSV normalisé — cabinets comptables)
                    </button>
                    {fecExporte ? (
                      <p role="status" className="bg-success-bg text-success mt-2 rounded-lg px-3 py-2 text-sm font-medium">
                        FEC exporté — 128 écritures (JournalCode, CompteNum, DatePiece, PieceNum, Debit, Credit, Devise).
                      </p>
                    ) : null}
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
