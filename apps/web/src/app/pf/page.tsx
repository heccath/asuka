// Console plateforme (SC-PF-01 → 06 — Sprint 16, US-P-01 → 06) : liste des
// opérateurs (tenants), création guidée (wizard 10 étapes, multi-tenant.md
// §3.2), activation, facturation. Données de démonstration en socle —
// branchement sur /api/v1/platform/* avec l'auth plateforme réelle.
'use client';

import { useState } from 'react';

import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Select,
  StatCard,
  Tabs,
  type BadgeTone,
  type Column,
} from '../../components/ui';

// ---------------------------------------------------------------------------
// Données de démonstration
// ---------------------------------------------------------------------------
interface TenantRow {
  id: string;
  code: string;
  name: string;
  country: string;
  currency: string;
  status: 'essai' | 'actif' | 'suspendu';
  wizard: string;
  products: number;
  users: number;
}

const DEMO_TENANTS: TenantRow[] = [
  {
    id: 'T1',
    code: 'SOLEIL',
    name: 'IMF Soleil Microfinance',
    country: 'SN',
    currency: 'XOF',
    status: 'actif',
    wizard: '10/10',
    products: 8,
    users: 14,
  },
  {
    id: 'T2',
    code: 'KAFO',
    name: 'Kafo Jiginew',
    country: 'ML',
    currency: 'XOF',
    status: 'essai',
    wizard: '7/10',
    products: 5,
    users: 6,
  },
  {
    id: 'T3',
    code: 'BAOBAB',
    name: 'Baobab Finance',
    country: 'CI',
    currency: 'XOF',
    status: 'actif',
    wizard: '10/10',
    products: 6,
    users: 9,
  },
  {
    id: 'T4',
    code: 'NOVAF',
    name: 'Nova Finance Bénin',
    country: 'BJ',
    currency: 'XOF',
    status: 'suspendu',
    wizard: '10/10',
    products: 4,
    users: 3,
  },
];

const TENANT_COLUMNS: Column<TenantRow>[] = [
  { key: 'code', header: 'Code', render: row => row.code },
  { key: 'name', header: 'Opérateur', render: row => row.name },
  { key: 'country', header: 'Pays', render: row => row.country },
  { key: 'currency', header: 'Devise', render: row => row.currency },
  {
    key: 'status',
    header: 'Statut',
    render: row => (
      <Badge tone={row.status === 'actif' ? 'success' : row.status === 'essai' ? 'warning' : 'danger'}>
        {row.status}
      </Badge>
    ),
  },
  { key: 'wizard', header: 'Wizard', render: row => row.wizard },
  { key: 'products', header: 'Produits', render: row => row.products },
  { key: 'users', header: 'Utilisateurs', render: row => row.users },
];

const WIZARD_STEPS = [
  { key: 'identite_localisation', label: 'Identité & localisation', status: 'fait' },
  { key: 'devises_langues', label: 'Devises & langues', status: 'fait' },
  { key: 'structure_organisationnelle', label: 'Structure organisationnelle', status: 'fait' },
  { key: 'profils_roles', label: 'Profils & rôles', status: 'fait' },
  { key: 'catalogue_produits', label: 'Catalogue de produits', status: 'fait' },
  { key: 'parametres_financiers', label: 'Paramètres financiers', status: 'en_cours' },
  { key: 'integrations', label: 'Intégrations', status: 'a_faire' },
  { key: 'branding', label: 'Branding', status: 'a_faire' },
  { key: 'utilisateurs_initiaux', label: 'Utilisateurs initiaux', status: 'a_faire' },
  { key: 'import_donnees', label: 'Import de données', status: 'a_faire' },
];

function stepTone(s: string): BadgeTone {
  return s === 'fait' ? 'success' : s === 'en_cours' ? 'warning' : 'neutral';
}

// --- Intégrations (US-P-08) -----------------------------------------------
interface IntegrationRow {
  id: string;
  provider: string;
  category: string;
  environment: 'sandbox' | 'production';
  status: 'configured' | 'tested' | 'active' | 'suspended';
  merchant: string;
}

const DEMO_INTEGRATIONS: IntegrationRow[] = [
  {
    id: 'I1',
    provider: 'Wave Mobile Money',
    category: 'mobile_money',
    environment: 'production',
    status: 'active',
    merchant: 'SN-WAVE-001',
  },
  {
    id: 'I2',
    provider: 'Orange Money',
    category: 'mobile_money',
    environment: 'sandbox',
    status: 'tested',
    merchant: 'SN-OM-002',
  },
  {
    id: 'I3',
    provider: 'Passerelle SMS',
    category: 'sms',
    environment: 'sandbox',
    status: 'configured',
    merchant: '—',
  },
  {
    id: 'I4',
    provider: 'SMTP transactionnel',
    category: 'email',
    environment: 'sandbox',
    status: 'configured',
    merchant: '—',
  },
];

function integrationTone(s: IntegrationRow['status']): BadgeTone {
  return s === 'active' ? 'success' : s === 'tested' ? 'success' : s === 'suspended' ? 'danger' : 'neutral';
}

const INTEGRATION_COLUMNS: Column<IntegrationRow>[] = [
  { key: 'provider', header: 'Fournisseur', render: r => r.provider },
  {
    key: 'category',
    header: 'Catégorie',
    render: r => <Badge tone="neutral">{r.category}</Badge>,
  },
  {
    key: 'environment',
    header: 'Environnement',
    render: r => (
      <Badge tone={r.environment === 'production' ? 'success' : 'warning'}>{r.environment}</Badge>
    ),
  },
  {
    key: 'status',
    header: 'Statut',
    render: r => <Badge tone={integrationTone(r.status)}>{r.status}</Badge>,
  },
  { key: 'merchant', header: 'Numéro marchand', render: r => r.merchant },
];

// --- Imports de migration initiale (US-P-10) -------------------------------
interface ImportRow {
  id: string;
  filename: string;
  type: string;
  total: number;
  imported: number;
  errors: number;
  status: 'termine' | 'partiel' | 'echec';
}

const DEMO_IMPORTS: ImportRow[] = [
  {
    id: 'J1',
    filename: 'clients-soleil-2026-08.csv',
    type: 'clients',
    total: 1240,
    imported: 1187,
    errors: 53,
    status: 'partiel',
  },
  {
    id: 'J2',
    filename: 'clients-kafo-init.csv',
    type: 'clients',
    total: 86,
    imported: 86,
    errors: 0,
    status: 'termine',
  },
  {
    id: 'J3',
    filename: 'clients-novaf-retry.csv',
    type: 'clients',
    total: 4,
    imported: 0,
    errors: 4,
    status: 'echec',
  },
];

function importTone(s: ImportRow['status']): BadgeTone {
  return s === 'termine' ? 'success' : s === 'partiel' ? 'warning' : 'danger';
}

const IMPORT_COLUMNS: Column<ImportRow>[] = [
  { key: 'filename', header: 'Fichier', render: r => r.filename },
  { key: 'type', header: 'Type', render: r => r.type },
  { key: 'total', header: 'Lignes', render: r => r.total },
  { key: 'imported', header: 'Importées', render: r => r.imported },
  { key: 'errors', header: 'Erreurs', render: r => r.errors },
  {
    key: 'status',
    header: 'Statut',
    render: r => <Badge tone={importTone(r.status)}>{r.status}</Badge>,
  },
];

// Supervision & support (SP20 — US-P-25/26) : compteurs d'usage par opérateur,
// jamais les données métier des clients (isolation stricte).
interface SupervisionRow {
  id: string;
  code: string;
  status: string;
  wizard: string;
  users: number;
  contracts: number;
  impaye: string;
  derniereActivite: string;
}

const DEMO_SUPERVISION: SupervisionRow[] = [
  {
    id: 'S1',
    code: 'SOLEIL',
    status: 'actif',
    wizard: '10/10',
    users: 14,
    contracts: 847,
    impaye: '0 FCFA',
    derniereActivite: 'il y a 12 min',
  },
  {
    id: 'S2',
    code: 'KAFO',
    status: 'essai',
    wizard: '7/10',
    users: 6,
    contracts: 42,
    impaye: '—',
    derniereActivite: 'il y a 2 h',
  },
  {
    id: 'S3',
    code: 'BAOBAB',
    status: 'actif',
    wizard: '10/10',
    users: 9,
    contracts: 512,
    impaye: '1 250 000 FCFA',
    derniereActivite: 'il y a 3 j',
  },
  {
    id: 'S4',
    code: 'NILO',
    status: 'suspendu',
    wizard: '10/10',
    users: 5,
    contracts: 231,
    impaye: '3 480 000 FCFA',
    derniereActivite: 'il y a 12 j',
  },
];

const SUPERVISION_COLUMNS: Column<SupervisionRow>[] = [
  { key: 'code', header: 'Opérateur', render: r => <span className="font-medium text-slate-800">{r.code}</span> },
  {
    key: 'status',
    header: 'État',
    render: r => (
      <Badge tone={r.status === 'actif' ? 'success' : r.status === 'essai' ? 'warning' : 'danger'}>
        {r.status}
      </Badge>
    ),
  },
  { key: 'wizard', header: 'Wizard', render: r => r.wizard },
  { key: 'users', header: 'Utilisateurs', render: r => r.users },
  { key: 'contracts', header: 'Contrats actifs', render: r => r.contracts },
  { key: 'impaye', header: 'Impayé facturation', render: r => r.impaye },
  { key: 'derniereActivite', header: 'Dernière activité', render: r => <span className="text-slate-500">{r.derniereActivite}</span> },
];

interface SupportSessionRow {
  id: string;
  tenant: string;
  agent: string;
  motif: string;
  fin: string;
  status: 'active' | 'cloturee';
}

const DEMO_SUPPORT_SESSIONS: SupportSessionRow[] = [
  {
    id: 'P1',
    tenant: 'KAFO',
    agent: 'support@asuka.app',
    motif: 'Assistance configuration caisse (ticket #42)',
    fin: 'dans 22 min',
    status: 'active',
  },
  {
    id: 'P2',
    tenant: 'SOLEIL',
    agent: 'support@asuka.app',
    motif: 'Diagnostic imports (ticket #37)',
    fin: 'clôturée hier',
    status: 'cloturee',
  },
];

const SUPPORT_COLUMNS: Column<SupportSessionRow>[] = [
  { key: 'tenant', header: 'Opérateur', render: r => <span className="font-medium text-slate-800">{r.tenant}</span> },
  { key: 'agent', header: 'Agent', render: r => <span className="text-slate-500">{r.agent}</span> },
  { key: 'motif', header: 'Motif', render: r => r.motif },
  { key: 'fin', header: 'Fin / clôture', render: r => <span className="text-slate-500">{r.fin}</span> },
  {
    key: 'status',
    header: 'Statut',
    render: r => <Badge tone={r.status === 'active' ? 'brand' : 'neutral'}>{r.status}</Badge>,
  },
];

// ---------------------------------------------------------------------------
// Console plateforme
// ---------------------------------------------------------------------------
export default function PlatformConsolePage() {
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState('KAFO');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [country, setCountry] = useState('SN');
  const [currency, setCurrency] = useState('XOF');
  const [adminEmail, setAdminEmail] = useState('');
  const [created, setCreated] = useState(false);
  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [importsOpen, setImportsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);

  const handleCreate = () => {
    if (code && name && adminEmail) setCreated(true);
  };

  const createForm = (
    <Card title="Créer un opérateur" className="mt-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Input
          label="Code"
          placeholder="EX: SOLARA"
          value={code}
          onChange={e => setCode(e.target.value)}
        />
        <Input
          label="Nom légal"
          placeholder="IMF Solara"
          value={name}
          onChange={e => setName(e.target.value)}
        />
        <Select
          label="Pays"
          value={country}
          onChange={e => setCountry(e.target.value)}
          options={[
            { value: 'SN', label: 'Sénégal (SN)' },
            { value: 'CI', label: "Côte d'Ivoire (CI)" },
            { value: 'ML', label: 'Mali (ML)' },
            { value: 'BJ', label: 'Bénin (BJ)' },
            { value: 'TG', label: 'Togo (TG)' },
          ]}
        />
        <Select
          label="Devise fonctionnelle"
          value={currency}
          onChange={e => setCurrency(e.target.value)}
          options={[
            { value: 'XOF', label: 'XOF — Franc CFA' },
            { value: 'XAF', label: 'XAF — Franc CFA' },
            { value: 'GNF', label: 'GNF — Franc guinéen' },
          ]}
        />
        <div className="md:col-span-2">
          <Input
            label="Email de l&apos;administrateur"
            placeholder="dg@operateur.imf"
            value={adminEmail}
            onChange={e => setAdminEmail(e.target.value)}
          />
        </div>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button variant="primary" onClick={handleCreate} disabled={!code || !name || !adminEmail}>
          Créer l&apos;environnement
        </Button>
        {created && (
          <p className="text-sm text-emerald-600">
            ✓ Tenant créé en mode essai — l&apos;accès super admin et le wizard 10 étapes sont provisionnés.
          </p>
        )}
      </div>
    </Card>
  );

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <header className="mb-6">
        <p className="text-sm font-medium uppercase tracking-wide text-brand-600">Console plateforme</p>
        <h1 className="text-2xl font-semibold text-slate-900">Opérateurs & onboarding</h1>
        <p className="mt-1 text-sm text-slate-500">
          Créer et piloter les IMF de la plateforme : tenants, configuration initiale, facturation.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard label="Opérateurs actifs" value="12" />
        <StatCard label="Onboarding en cours" value="3" />
        <StatCard label="CA abonnements (mois)" value="4,2 M FCFA" />
      </div>

      <div className="mt-6">
        <Tabs
          ariaLabel="Console plateforme"
          tabs={[
            {
              id: 'tenants',
              label: 'Opérateurs',
              content: (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-slate-500">
                      {DEMO_TENANTS.length} opérateurs — cliquer sur une ligne pour ouvrir le wizard.
                    </p>
                    <Button variant="primary" onClick={() => setShowForm(v => !v)}>
                      {showForm ? 'Fermer' : '+ Nouvel opérateur'}
                    </Button>
                  </div>
                  {showForm && createForm}
                  <Card>
                    <DataTable
                      columns={TENANT_COLUMNS}
                      data={DEMO_TENANTS}
                      rowKey={r => r.id}
                      onRowClick={row => setSelected(row.code)}
                    />
                  </Card>
                </div>
              ),
            },
            {
              id: 'wizard',
              label: 'Wizard',
              content: (
                <div className="grid gap-4 lg:grid-cols-3">
                  <Card title="Étapes de configuration" className="lg:col-span-2">
                    <ul className="divide-y divide-slate-100">
                      {WIZARD_STEPS.map((step, i) => (
                        <li key={step.key} className="flex items-center gap-3 py-2.5">
                          <span
                            className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                              step.status === 'fait'
                                ? 'bg-emerald-100 text-emerald-700'
                                : step.status === 'en_cours'
                                  ? 'bg-brand-100 text-brand-700'
                                  : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {i + 1}
                          </span>
                          <span className="flex-1 text-sm text-slate-700">{step.label}</span>
                          <Badge tone={stepTone(step.status)}>{step.status}</Badge>
                        </li>
                      ))}
                    </ul>
                  </Card>
                  <Card title={`Opérateur : ${selected}`}>
                    <dl className="space-y-3 text-sm">
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Devise fonctionnelle</dt>
                        <dd className="font-medium">XOF</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Structure siège</dt>
                        <dd className="font-medium">Créée</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Profils pré-configurés</dt>
                        <dd className="font-medium">8 / 8</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Produits standards</dt>
                        <dd className="font-medium">MCI · EPN · TON</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Super admin opérateur</dt>
                        <dd className="font-medium text-emerald-600">Provisionné</dd>
                      </div>
                    </dl>
                    <p className="mt-4 text-xs text-slate-400">
                      Chaque étape est sauvegardable et reprenable — le wizard n&apos;est pas bloquant (US-P-02).
                    </p>
                  </Card>
                </div>
              ),
            },
            {
              id: 'integrations',
              label: 'Intégrations',
              content: (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <p className="text-sm text-slate-500">
                      Connecteurs mobile money, SMS et email — sandbox d&apos;abord, secrets chiffrés
                      (AES-256-GCM), mise en production uniquement après validation des tests sandbox
                      (US-P-08, integrations.md §7).
                    </p>
                    <Button variant="secondary" onClick={() => setIntegrationsOpen(v => !v)}>
                      {integrationsOpen ? 'Fermer' : '+ Configurer un connecteur'}
                    </Button>
                  </div>
                  {integrationsOpen && (
                    <Card title="Configurer un connecteur (sandbox)">
                      <div className="grid gap-4 md:grid-cols-2">
                        <Select
                          label="Fournisseur"
                          value="WAVE"
                          onChange={() => undefined}
                          options={[
                            { value: 'WAVE', label: 'Wave Mobile Money' },
                            { value: 'ORANGE_MONEY', label: 'Orange Money' },
                            { value: 'MTN_MOMO', label: 'MTN MoMo' },
                            { value: 'SMS_GW', label: 'Passerelle SMS' },
                            { value: 'EMAIL_SMTP', label: 'SMTP transactionnel' },
                          ]}
                        />
                        <Input
                          label="Numéro marchand"
                          placeholder="SN-WAVE-XXX"
                          value=""
                          onChange={() => undefined}
                        />
                      </div>
                      <p className="mt-3 text-xs text-slate-400">
                        Les clés API saisies sont chiffrées en base et jamais exposées par l&apos;API. La
                        configuration directe en production est refusée : d&apos;abord tester en sandbox,
                        puis activer.
                      </p>
                    </Card>
                  )}
                  <Card>
                    <DataTable
                      columns={INTEGRATION_COLUMNS}
                      data={DEMO_INTEGRATIONS}
                      rowKey={r => r.id}
                    />
                  </Card>
                </div>
              ),
            },
            {
              id: 'imports',
              label: 'Imports',
              content: (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <p className="text-sm text-slate-500">
                      Migration initiale des clients (US-P-10) : contrôle qualité ligne à ligne — aucune
                      ligne invalide n&apos;est importée, un rapport d&apos;erreurs est fourni pour correction.
                    </p>
                    <Button variant="secondary" onClick={() => setImportsOpen(v => !v)}>
                      {importsOpen ? 'Fermer' : '+ Importer un CSV'}
                    </Button>
                  </div>
                  {importsOpen && (
                    <Card title="Importer un fichier CSV">
                      <div className="grid gap-4 md:grid-cols-2">
                        <Input
                          label="Fichier"
                          placeholder="clients-migration.csv"
                          value=""
                          onChange={() => undefined}
                        />
                        <Select
                          label="Type"
                          value="clients"
                          onChange={() => undefined}
                          options={[{ value: 'clients', label: 'Clients' }]}
                        />
                      </div>
                      <p className="mt-3 text-xs text-slate-400">
                        Colonnes attendues : first_name, last_name, phone (obligatoires), email, type.
                        Les clients importés arrivent en statut « prospect » — KYC à valider.
                      </p>
                    </Card>
                  )}
                  <Card>
                    <DataTable columns={IMPORT_COLUMNS} data={DEMO_IMPORTS} rowKey={r => r.id} />
                  </Card>
                  <Card title="Rapport d&apos;erreurs — J1 (extrait)">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                          <th className="py-2 pr-3 font-medium">Ligne</th>
                          <th className="py-2 pr-3 font-medium">Colonne</th>
                          <th className="py-2 font-medium">Erreur</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          ['14', 'phone', 'Téléphone invalide : « 77123 ».'],
                          ['27', 'first_name', 'Colonne requise manquante.'],
                          ['31', 'phone', 'Téléphone invalide : « +221 77 abc ».'],
                          ['52', 'last_name', 'Colonne requise manquante.'],
                        ].map(([line, column, message]) => (
                          <tr key={`${line}-${column}`} className="border-b border-slate-50">
                            <td className="py-2 pr-3 text-slate-500">{line}</td>
                            <td className="py-2 pr-3">
                              <Badge tone="neutral">{column}</Badge>
                            </td>
                            <td className="py-2 text-slate-700">{message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Card>
                </div>
              ),
            },
            {
              id: 'facturation',
              label: 'Facturation',
              content: (
                <Card title="Facturation par opérateur">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                        <th className="py-2 pr-3 font-medium">Opérateur</th>
                        <th className="py-2 pr-3 font-medium">Période</th>
                        <th className="py-2 pr-3 font-medium">Montant</th>
                        <th className="py-2 font-medium">Statut</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        ['SOLEIL', 'août 2026', '850 000 FCFA', 'payee'],
                        ['KAFO', 'août 2026', '450 000 FCFA', 'emise'],
                        ['BAOBAB', 'août 2026', '520 000 FCFA', 'payee'],
                      ].map(([op, period, amount, status]) => (
                        <tr key={op} className="border-b border-slate-50">
                          <td className="py-2 pr-3 font-medium text-slate-700">{op}</td>
                          <td className="py-2 pr-3 text-slate-500">{period}</td>
                          <td className="py-2 pr-3 text-slate-700">{amount}</td>
                          <td className="py-2">
                            <Badge tone={status === 'payee' ? 'success' : 'warning'}>{status}</Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              ),
            },
            {
              id: 'supervision',
              label: 'Supervision',
              content: (
                <div className="space-y-4">
                  <p className="text-sm text-slate-500">
                    Santé des opérateurs (US-P-25) : compteurs d&apos;usage uniquement — les données
                    métier des clients ne sont jamais exposées à la plateforme (isolation stricte).
                  </p>
                  <Card>
                    <DataTable
                      columns={SUPERVISION_COLUMNS}
                      data={DEMO_SUPERVISION}
                      rowKey={r => r.id}
                    />
                  </Card>
                </div>
              ),
            },
            {
              id: 'support',
              label: 'Support',
              content: (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <p className="text-sm text-slate-500">
                      Assistance tracée (US-P-26) : chaque session est temporaire, limitée et journalisée
                      dans l&apos;audit — jamais d&apos;accès silencieux.
                    </p>
                    <Button variant="secondary" onClick={() => setSupportOpen(v => !v)}>
                      {supportOpen ? 'Fermer' : '+ Ouvrir une session'}
                    </Button>
                  </div>
                  {supportOpen && (
                    <Card title="Nouvelle session d&apos;assistance">
                      <div className="grid gap-4 md:grid-cols-2">
                        <Select
                          label="Opérateur"
                          value="SOLEIL"
                          onChange={() => undefined}
                          options={DEMO_TENANTS.map(t => ({ value: t.code, label: t.code }))}
                        />
                        <Select
                          label="Durée"
                          value="30"
                          onChange={() => undefined}
                          options={[
                            { value: '30', label: '30 minutes' },
                            { value: '60', label: '1 heure' },
                            { value: '240', label: '4 heures (max)' },
                          ]}
                        />
                      </div>
                      <Input
                        className="mt-4"
                        label="Motif / n° de ticket"
                        placeholder="Assistance configuration caisse (ticket #42)"
                        value=""
                        onChange={() => undefined}
                      />
                      <p className="mt-3 text-xs text-slate-400">
                        L&apos;ouverture et la clôture sont tracées dans l&apos;audit (action
                        support.session_opened / session_closed).
                      </p>
                    </Card>
                  )}
                  <Card>
                    <DataTable
                      columns={SUPPORT_COLUMNS}
                      data={DEMO_SUPPORT_SESSIONS}
                      rowKey={r => r.id}
                    />
                  </Card>
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
