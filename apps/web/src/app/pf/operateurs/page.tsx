// Console plateforme (SC-PF-01 → 06 — Sprint 16, US-P-01 → 06) : liste des
// opérateurs (tenants), création guidée (wizard 10 étapes, multi-tenant.md
// §3.2), activation, facturation. Données de démonstration en socle —
// branchement sur /api/v1/platform/* avec l'auth plateforme réelle.
'use client';

import { useEffect, useState } from 'react';

import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  Select,
  StatCard,
  Tabs,
  type BadgeTone,
  type Column,
} from '../../../components/ui';
import { DetailGrid, IconAction } from '../../../components/ui/DetailGrid';
import { useSession } from '../../../components/auth/AuthGate';
import { ApiError } from '../../../lib/api';
import {
  createOperatorApi,
  fetchPlatformBilling,
  fetchSupervision,
  fetchTenantDetail,
  fetchTenants,
  fetchWizardApi,
  updateTenantStatusApi,
  updateWizardApi,
  type ApiSupervisionRow,
  type ApiTenantDetail,
  type ApiWizardStep,
} from '../../../lib/platform-operators';
import {
  fetchSupportSessions,
  openSupportSessionApi,
  type SupportSessionRow as ApiSupportSession,
} from '../../../lib/supervision';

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
  const { isDemo } = useSession();
  const [showForm, setShowForm] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [country, setCountry] = useState('SN');
  const [currency, setCurrency] = useState('XOF');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [created, setCreated] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [importsOpen, setImportsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);

  // Wizard (US-P-02) — étapes réelles d'un opérateur.
  const [wizardTenantId, setWizardTenantId] = useState('');
  const [wizardSteps, setWizardSteps] = useState<ApiWizardStep[] | null>(null);
  const [wizardBusy, setWizardBusy] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);

  // Opérateurs — liste live (API) + actions par ligne (détail, statut).
  const [tenants, setTenants] = useState<TenantRow[]>(isDemo ? DEMO_TENANTS : []);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [tenantsError, setTenantsError] = useState<string | null>(null);
  const [detailTarget, setDetailTarget] = useState<TenantRow | null>(null);
  const [detail, setDetail] = useState<ApiTenantDetail | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [statusTarget, setStatusTarget] = useState<TenantRow | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusSent, setStatusSent] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Onglets consolidés (US-P-08 → 26) : facturation, supervision, support.
  const [billingCa, setBillingCa] = useState(0);
  const [liveInvoices, setLiveInvoices] = useState<
    { id: string; tenant_code: string; period: string; amount: number; status: string }[]
  >([]);
  const [liveSupervision, setLiveSupervision] = useState<ApiSupervisionRow[]>([]);
  const [liveSessions, setLiveSessions] = useState<ApiSupportSession[]>([]);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionTenantId, setSessionTenantId] = useState('');
  const [sessionReason, setSessionReason] = useState('');
  const [sessionDuration, setSessionDuration] = useState('30');

  useEffect(() => {
    if (isDemo) return;
    (async () => {
      try {
        const list = await fetchTenants();
        setTenants(
          list.map(t => ({
            id: t.id,
            code: t.code,
            name: t.name,
            country: t.country,
            currency: t.base_currency,
            status: (t.status as TenantRow['status']) ?? 'essai',
            wizard: `${t.wizard_done}/${t.wizard_total}`,
            products: t.products,
            users: t.users,
          }))
        );
        setLiveLoaded(true);
        setTenantsError(null);
      } catch (err) {
        setTenantsError(err instanceof ApiError ? err.message : 'Impossible de charger les opérateurs.');
      }
      // Onglets consolidés (facturation, supervision, support) — US-P-19 → 26.
      try {
        const [billing, sup, sessions] = await Promise.all([
          fetchPlatformBilling(),
          fetchSupervision(),
          fetchSupportSessions(),
        ]);
        setBillingCa(billing.totals.ca_abonnements);
        setLiveInvoices(
          billing.invoices.map(i => ({
            id: i.id,
            tenant_code: i.tenant_code,
            period: i.period,
            amount: i.amount,
            status: i.status,
          }))
        );
        setLiveSupervision(sup);
        setLiveSessions(sessions);
      } catch {
        // Onglets consolidés indisponibles : affichés vides (jamais de démo en live).
      }
    })();
  }, [isDemo]);

  const openSession = async () => {
    if (!sessionTenantId) return;
    setSessionBusy(true);
    setSessionError(null);
    try {
      await openSupportSessionApi({
        tenantId: sessionTenantId,
        reason: sessionReason.trim(),
        durationMinutes: Number(sessionDuration),
      });
      setSessionReason('');
      setSessionTenantId('');
      setSupportOpen(false);
      setLiveSessions(await fetchSupportSessions());
    } catch (err) {
      setSessionError(err instanceof ApiError ? err.message : 'Ouverture impossible — réessayez.');
    } finally {
      setSessionBusy(false);
    }
  };

  const openDetail = async (row: TenantRow) => {
    setDetailTarget(row);
    setDetail(null);
    if (isDemo) return;
    setDetailBusy(true);
    try {
      setDetail(await fetchTenantDetail(row.id));
    } catch {
      setDetail(null);
    } finally {
      setDetailBusy(false);
    }
  };

  const confirmStatus = async () => {
    if (!statusTarget) return;
    const next: 'actif' | 'suspendu' =
      statusTarget.status === 'suspendu' ? 'actif' : 'suspendu';
    setStatusBusy(true);
    setStatusError(null);
    try {
      if (!isDemo) {
        await updateTenantStatusApi(statusTarget.id, next);
      }
      setTenants(prev => prev.map(t => (t.id === statusTarget.id ? { ...t, status: next } : t)));
      setStatusSent(true);
      setTimeout(() => setStatusTarget(null), 1400);
    } catch (err) {
      setStatusError(err instanceof ApiError ? err.message : 'Changement de statut impossible — réessayez.');
    } finally {
      setStatusBusy(false);
    }
  };

  const tenantColumns: Column<TenantRow>[] = [
    { key: 'code', header: 'Code', render: row => row.code },
    { key: 'name', header: 'Opérateur', sortable: true, render: row => <span className="font-medium">{row.name}</span> },
    { key: 'country', header: 'Pays', render: row => row.country },
    { key: 'currency', header: 'Devise', render: row => row.currency },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={row.status === 'actif' ? 'success' : row.status === 'essai' ? 'warning' : 'danger'}>
          {row.status}
        </Badge>
      ),
    },
    { key: 'wizard', header: 'Wizard', render: row => row.wizard },
    { key: 'products', header: 'Produits', render: row => row.products },
    { key: 'users', header: 'Utilisateurs', render: row => row.users },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => (
        <IconAction
          label={row.status === 'suspendu' ? `Réactiver ${row.name}` : `Suspendre ${row.name}`}
          onClick={() => {
            setStatusTarget(row);
            setStatusSent(false);
            setStatusError(null);
          }}
        >
          <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M10 2a.75.75 0 0 1 .75.75v6.94l1.97-1.97a.75.75 0 1 1 1.06 1.06l-3.25 3.25a.75.75 0 0 1-1.06 0L6.22 8.78a.75.75 0 1 1 1.06-1.06l1.97 1.97V2.75A.75.75 0 0 1 10 2ZM4 13.25a.75.75 0 0 1 .75.75v1.25c0 .14.11.25.25.25h10a.25.25 0 0 0 .25-.25V14a.75.75 0 0 1 1.5 0v1.25A1.75 1.75 0 0 1 15 17H5a1.75 1.75 0 0 1-1.75-1.75V14A.75.75 0 0 1 4 13.25Z"
              clipRule="evenodd"
            />
          </svg>
        </IconAction>
      ),
    },
  ];

  const handleCreate = async () => {
    if (isDemo) {
      setCreated(true);
      return;
    }
    setCreateBusy(true);
    setCreateError(null);
    try {
      await createOperatorApi({
        code: code.trim(),
        name: name.trim(),
        country,
        currency,
        adminEmail: adminEmail.trim(),
        adminPassword,
      });
      setCreated(true);
      setCode('');
      setName('');
      setAdminEmail('');
      setAdminPassword('');
      setShowForm(false);
      const list = await fetchTenants();
      setTenants(
        list.map(t => ({
          id: t.id,
          code: t.code,
          name: t.name,
          country: t.country,
          currency: t.base_currency,
          status: (t.status as TenantRow['status']) ?? 'essai',
          wizard: `${t.wizard_done}/${t.wizard_total}`,
          products: t.products,
          users: t.users,
        }))
      );
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Création impossible — réessayez.');
    } finally {
      setCreateBusy(false);
    }
  };

  const loadWizard = async (tenantId: string) => {
    setWizardTenantId(tenantId);
    if (isDemo) {
      setWizardSteps(
        WIZARD_STEPS.map(s => ({ step_key: s.key, label: s.label, status: s.status }))
      );
      return;
    }
    if (!tenantId) {
      setWizardSteps(null);
      return;
    }
    setWizardBusy(true);
    setWizardError(null);
    try {
      setWizardSteps(await fetchWizardApi(tenantId));
    } catch (err) {
      setWizardError(err instanceof ApiError ? err.message : 'Wizard indisponible.');
      setWizardSteps(null);
    } finally {
      setWizardBusy(false);
    }
  };

  const toggleWizardStep = async (step: ApiWizardStep) => {
    if (!wizardTenantId) return;
    if (isDemo) {
      setWizardSteps(prev =>
        (prev ?? []).map(s => (s.step_key === step.step_key ? { ...s, status: 'fait' } : s))
      );
      return;
    }
    const next: 'a_faire' | 'en_cours' | 'fait' = step.status === 'fait' ? 'en_cours' : 'fait';
    setWizardBusy(true);
    setWizardError(null);
    try {
      await updateWizardApi(wizardTenantId, step.step_key, next);
      setWizardSteps(await fetchWizardApi(wizardTenantId));
    } catch (err) {
      setWizardError(err instanceof ApiError ? err.message : 'Mise à jour impossible.');
    } finally {
      setWizardBusy(false);
    }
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
        <div className="md:col-span-2">
          <Input
            label="Mot de passe administrateur"
            type="password"
            placeholder="8 caractères minimum"
            value={adminPassword}
            onChange={e => setAdminPassword(e.target.value)}
            hint="Compte super admin de l'opérateur (connexion sur le portail)."
          />
        </div>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button
          variant="primary"
          loading={createBusy}
          disabled={createBusy || !code || !name || !adminEmail || !adminPassword}
          onClick={() => void handleCreate()}
        >
          Créer l&apos;environnement
        </Button>
        {createError ? (
          <p role="alert" className="rounded-xl border border-danger/20 bg-danger-bg px-3 py-2 text-sm font-medium text-danger">
            {createError}
          </p>
        ) : null}
        {created && !createError ? (
          <p className="text-sm text-emerald-600">
            ✓ Tenant créé en mode essai — l&apos;accès super admin et le wizard 10 étapes sont provisionnés.
          </p>
        ) : null}
      </div>
    </Card>
  );

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <header className="mb-6">
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Console plateforme
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Opérateurs & onboarding
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Créer et piloter les IMF de la plateforme : tenants, configuration initiale, facturation.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          label="Opérateurs actifs"
          value={isDemo ? '12' : String(tenants.filter(t => t.status === 'actif').length)}
        />
        <StatCard
          label="Onboarding en cours"
          value={isDemo ? '3' : String(tenants.filter(t => t.status === 'essai').length)}
        />
        <StatCard
          label="CA abonnements (mois)"
          value={
            isDemo
              ? '4,2 M FCFA'
              : billingCa > 0
                ? new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(billingCa) + ' FCFA'
                : '0 FCFA'
          }
        />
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
                      {tenants.length} opérateurs — {liveLoaded ? 'synchronisés avec l’API.' : isDemo ? 'mode démo.' : 'chargement…'}
                    </p>
                    <Button variant="primary" onClick={() => setShowForm(v => !v)}>
                      {showForm ? 'Fermer' : '+ Nouvel opérateur'}
                    </Button>
                  </div>
                  {tenantsError ? (
                    <p role="alert" className="rounded-xl border border-danger/20 bg-danger-bg px-3 py-2 text-sm font-medium text-danger">
                      {tenantsError}
                    </p>
                  ) : null}
                  {showForm && createForm}
                  <Card>
                    <DataTable
                      columns={tenantColumns}
                      data={tenants}
                      rowKey={r => r.id}
                      onRowClick={row => {
                        void openDetail(row);
                      }}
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
                    <div className="mb-3">
                      <Select
                        label="Opérateur"
                        value={wizardTenantId}
                        onChange={e => void loadWizard(e.target.value)}
                        placeholder="Choisir un opérateur"
                        options={tenants.map(t => ({ label: `${t.code} · ${t.name}`, value: t.id }))}
                        className="w-full"
                      />
                    </div>
                    {wizardError ? (
                      <p role="alert" className="rounded-xl border border-danger/20 bg-danger-bg px-3 py-2 text-sm font-medium text-danger">
                        {wizardError}
                      </p>
                    ) : null}
                    {wizardSteps ? (
                      <ul className="divide-y divide-slate-100">
                        {wizardSteps.map((step, i) => (
                          <li key={step.step_key} className="flex items-center gap-3 py-2.5">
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
                            <span className="flex-1 text-sm text-slate-700">{step.label ?? step.step_key}</span>
                            <Badge tone={stepTone(step.status)}>{step.status}</Badge>
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={wizardBusy}
                              disabled={wizardBusy}
                              onClick={() => void toggleWizardStep(step)}
                            >
                              {step.status === 'fait' ? 'Rouvrir' : 'Marquer fait'}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-slate-500">
                        {wizardBusy ? 'Chargement…' : 'Sélectionnez un opérateur pour voir sa progression (US-P-02).'}
                      </p>
                    )}
                  </Card>
                  <Card title={`Opérateur : ${tenants.find(t => t.id === wizardTenantId)?.code ?? '—'}`}>
                    <DetailGrid
                      items={
                        isDemo
                          ? [
                              ['Devise fonctionnelle', currency],
                              ['Structure siège', 'Créée'],
                              ['Profils pré-configurés', '8 / 8'],
                              ['Produits standards', 'MCI · EPN · TON'],
                              ['Super admin opérateur', 'Provisionné'],
                            ]
                          : (() => {
                              const t = tenants.find(t => t.id === wizardTenantId);
                              return [
                                ['Devise fonctionnelle', t?.currency ?? '—'],
                                ['Statut', t?.status ?? '—'],
                                ['Wizard', t?.wizard ?? '—'],
                                ['Produits', t ? String(t.products) : '—'],
                                ['Utilisateurs', t ? String(t.users) : '—'],
                              ];
                            })()
                      }
                    />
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
                    {isDemo ? (
                      <Button variant="secondary" onClick={() => setIntegrationsOpen(v => !v)}>
                        {integrationsOpen ? 'Fermer' : '+ Configurer un connecteur'}
                      </Button>
                    ) : null}
                  </div>
                  {isDemo && integrationsOpen && (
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
                  {isDemo ? (
                    <Card>
                      <DataTable
                        columns={INTEGRATION_COLUMNS}
                        data={DEMO_INTEGRATIONS}
                        rowKey={r => r.id}
                      />
                    </Card>
                  ) : (
                    <Card>
                      <p className="px-2.5 py-3 text-sm text-slate-500">
                        La gestion des connecteurs se fait dans le back-office de chaque opérateur
                        (Paramètres → Intégrations) : la console plateforme n&apos;expose pas les
                        configurations individuelles.
                      </p>
                    </Card>
                  )}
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
                    {isDemo ? (
                      <Button variant="secondary" onClick={() => setImportsOpen(v => !v)}>
                        {importsOpen ? 'Fermer' : '+ Importer un CSV'}
                      </Button>
                    ) : null}
                  </div>
                  {isDemo && importsOpen && (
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
                  {isDemo ? (
                    <>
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
                    </>
                  ) : (
                    <Card>
                      <p className="px-2.5 py-3 text-sm text-slate-500">
                        Les imports de migration se lancent dans le back-office de chaque opérateur
                        (avec son propre plan comptable et ses structures) : la console plateforme
                        n&apos;expose pas les historiques d&apos;import individuels.
                      </p>
                    </Card>
                  )}
                </div>
              ),
            },
            {
              id: 'facturation',
              label: 'Facturation',
              content: (
                <Card title="Facturation par opérateur">
                  {isDemo ? (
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
                  ) : liveInvoices.length === 0 ? (
                    <p className="px-2.5 py-3 text-sm text-slate-500">
                      Aucune facture émise pour le moment.
                    </p>
                  ) : (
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
                        {liveInvoices.map(inv => (
                          <tr key={inv.id} className="border-b border-slate-50">
                            <td className="py-2 pr-3 font-medium text-slate-700">{inv.tenant_code}</td>
                            <td className="py-2 pr-3 text-slate-500">{inv.period}</td>
                            <td className="py-2 pr-3 text-slate-700">
                              {inv.amount.toLocaleString('fr-FR')} FCFA
                            </td>
                            <td className="py-2">
                              <Badge tone={inv.status === 'payee' ? 'success' : 'warning'}>
                                {inv.status}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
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
                  {isDemo ? (
                    <Card>
                      <DataTable
                        columns={SUPERVISION_COLUMNS}
                        data={DEMO_SUPERVISION}
                        rowKey={r => r.id}
                      />
                    </Card>
                  ) : (
                    <Card>
                      {liveSupervision.length === 0 ? (
                        <p className="px-2.5 py-3 text-sm text-slate-500">
                          Aucun opérateur à superviser pour le moment.
                        </p>
                      ) : (
                        <DataTable
                          columns={SUPERVISION_COLUMNS}
                          data={liveSupervision.map(s => ({
                            id: s.id,
                            code: s.code,
                            status: s.status,
                            wizard: `${s.wizard_done}/${s.wizard_total}`,
                            users: s.users,
                            contracts: s.contracts_actifs,
                            impaye:
                              s.impaye_facturation > 0
                                ? s.impaye_facturation.toLocaleString('fr-FR') + ' FCFA'
                                : '0 FCFA',
                            derniereActivite: s.derniere_activite
                              ? new Date(s.derniere_activite).toLocaleDateString('fr-FR')
                              : '—',
                          }))}
                          rowKey={r => r.id}
                        />
                      )}
                    </Card>
                  )}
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
                          value={isDemo ? 'SOLEIL' : sessionTenantId}
                          onChange={e =>
                            isDemo ? undefined : setSessionTenantId(e.target.value)
                          }
                          options={(isDemo ? DEMO_TENANTS : tenants).map(t => ({
                            value: t.id,
                            label: t.code,
                          }))}
                        />
                        <Select
                          label="Durée"
                          value={sessionDuration}
                          onChange={e => setSessionDuration(e.target.value)}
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
                        value={sessionReason}
                        onChange={e => setSessionReason(e.target.value)}
                      />
                      {sessionError ? (
                        <p role="alert" className="rounded-xl border border-danger/20 bg-danger-bg px-3 py-2 text-sm font-medium text-danger">
                          {sessionError}
                        </p>
                      ) : null}
                      <div className="mt-3 flex gap-2">
                        {isDemo ? (
                          <Button
                            size="sm"
                            onClick={() => {
                              setSessionReason('');
                              setSupportOpen(false);
                            }}
                          >
                            Ouvrir (démo)
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            loading={sessionBusy}
                            disabled={sessionBusy || !sessionTenantId || !sessionReason.trim()}
                            onClick={() => void openSession()}
                          >
                            Ouvrir la session
                          </Button>
                        )}
                      </div>
                      <p className="mt-3 text-xs text-slate-400">
                        L&apos;ouverture et la clôture sont tracées dans l&apos;audit (action
                        support.session_opened / session_closed).
                      </p>
                    </Card>
                  )}
                  {isDemo ? (
                    <Card>
                      <DataTable
                        columns={SUPPORT_COLUMNS}
                        data={DEMO_SUPPORT_SESSIONS}
                        rowKey={r => r.id}
                      />
                    </Card>
                  ) : (
                    <Card>
                      {liveSessions.length === 0 ? (
                        <p className="px-2.5 py-3 text-sm text-slate-500">
                          Aucune session d&apos;assistance en cours.
                        </p>
                      ) : (
                        <DataTable
                          columns={SUPPORT_COLUMNS}
                          data={
                            liveSessions.map(
                              (s): SupportSessionRow => ({
                                id: s.id,
                                tenant: s.tenant_code,
                                agent: s.opened_by_email,
                                motif: s.reason,
                                fin:
                                  s.status_effectif === 'active'
                                    ? `expire ${new Date(s.expires_at).toLocaleDateString('fr-FR')}`
                                    : 'clôturée',
                                status: s.status_effectif === 'active' ? 'active' : 'cloturee',
                              })
                            )
                          }
                          rowKey={r => r.id}
                        />
                      )}
                    </Card>
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>

      {/* Détail d'un opérateur (structures, produits, wizard) */}
      <Modal
        open={detailTarget !== null}
        onClose={() => setDetailTarget(null)}
        size="lg"
        title={detailTarget ? `${detailTarget.name}` : 'Opérateur'}
        description={detailTarget ? `${detailTarget.code} · statut ${detailTarget.status}` : undefined}
        footer={
          detailTarget ? (
            <Button variant="secondary" onClick={() => setDetailTarget(null)}>
              Fermer
            </Button>
          ) : null
        }
      >
        {detailTarget ? (
          <div className="space-y-4">
            {detailBusy ? (
              <p className="text-sm text-slate-500">Chargement du détail…</p>
            ) : isDemo || !detail ? (
              <DetailGrid
                items={[
                  ['Code', detailTarget.code],
                  ['Pays', detailTarget.country],
                  ['Devise', detailTarget.currency],
                  ['Wizard', detailTarget.wizard],
                  ['Produits', String(detailTarget.products)],
                  ['Utilisateurs', String(detailTarget.users)],
                ]}
              />
            ) : (
              <>
                <DetailGrid
                  items={[
                    ['Code', String(detail.code ?? detailTarget.code)],
                    ['Statut', String(detail.status ?? detailTarget.status)],
                    ['Structures', String(Array.isArray(detail.structures) ? detail.structures.length : 0)],
                    ['Produits', String(Array.isArray(detail.products) ? detail.products.length : 0)],
                    [
                      'Étapes wizard',
                      Array.isArray(detail.wizard)
                        ? `${detail.wizard.filter(w => (w as { status?: string }).status === 'fait').length}/${detail.wizard.length}`
                        : detailTarget.wizard,
                    ],
                  ]}
                />
                {Array.isArray(detail.structures) && detail.structures.length > 0 ? (
                  <div>
                    <p className="mb-2 text-sm font-semibold text-slate-900">Structures</p>
                    <ul className="space-y-1.5">
                      {(detail.structures as { id: string; type: string; name: string; zone: string | null }[]).map(s => (
                        <li
                          key={s.id}
                          className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-[13px]"
                        >
                          <span className="font-medium text-slate-800">{s.name}</span>
                          <span className="text-xs text-slate-500">
                            {s.type} · {s.zone ?? '—'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Suspendre / réactiver un opérateur */}
      <Modal
        open={statusTarget !== null}
        onClose={() => setStatusTarget(null)}
        title={
          statusTarget
            ? statusTarget.status === 'suspendu'
              ? `Réactiver ${statusTarget.name}`
              : `Suspendre ${statusTarget.name}`
            : 'Statut'
        }
        description={
          statusTarget
            ? statusTarget.status === 'suspendu'
              ? 'L’opérateur retrouvera un accès complet à la plateforme.'
              : 'Les utilisateurs de l’opérateur perdront immédiatement l’accès — action tracée (audit).'
            : undefined
        }
        footer={
          statusTarget ? (
            <>
              <Button variant="secondary" onClick={() => setStatusTarget(null)}>
                Annuler
              </Button>
              <Button
                variant={statusTarget.status === 'suspendu' ? 'primary' : 'danger'}
                loading={statusBusy}
                onClick={() => void confirmStatus()}
              >
                {statusTarget.status === 'suspendu' ? 'Réactiver' : 'Suspendre définitivement'}
              </Button>
            </>
          ) : null
        }
      >
        {statusTarget ? (
          <div className="space-y-4">
            {statusError ? (
              <p role="alert" className="rounded-xl border border-danger/20 bg-danger-bg px-3 py-2 text-sm font-medium text-danger">
                {statusError}
              </p>
            ) : null}
            {statusSent ? (
              <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
                Statut mis à jour — audit tracé.
              </p>
            ) : null}
            <DetailGrid
              items={[
                ['Opérateur', statusTarget.name],
                ['Code', statusTarget.code],
                ['Statut actuel', statusTarget.status],
                ['Wizard', statusTarget.wizard],
                ['Utilisateurs', String(statusTarget.users)],
              ]}
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
