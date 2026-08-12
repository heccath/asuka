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
          ]}
        />
      </div>
    </div>
  );
}
