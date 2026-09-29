'use client';

// Données partagées du module Opérateurs & onboarding : types de lignes,
// libellés rôles/produits et jeux de démonstration (aucune donnée métier réelle).

import { Badge, type BadgeTone, type Column } from '../../../components/ui';

// --- Opérateur (tenant) -----------------------------------------------------
export interface TenantRow {
  id: string;
  code: string;
  name: string;
  country: string;
  currency: string;
  status: 'essai' | 'actif' | 'suspendu';
  products: number;
  users: number;
  legalName?: string | null;
  sigle?: string | null;
  city?: string | null;
  region?: string | null;
  headquartersAddress?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  website?: string | null;
  directorName?: string | null;
  logoUrl?: string | null;
  primaryColor?: string | null;
}

export const DEMO_TENANTS: TenantRow[] = [
  {
    id: 'T1',
    code: 'SOLEIL',
    name: 'IMF Soleil Microfinance',
    country: 'SN',
    currency: 'XOF',
    status: 'actif',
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
    products: 4,
    users: 3,
  },
];

export const COUNTRY_OPTIONS = [
  { value: 'SN', label: 'Sénégal (SN)' },
  { value: 'CI', label: "Côte d'Ivoire (CI)" },
  { value: 'ML', label: 'Mali (ML)' },
  { value: 'BJ', label: 'Bénin (BJ)' },
  { value: 'TG', label: 'Togo (TG)' },
];

export const CURRENCY_OPTIONS = [
  { value: 'XOF', label: 'XOF — Franc CFA' },
  { value: 'XAF', label: 'XAF — Franc CFA' },
  { value: 'GNF', label: 'GNF — Franc guinéen' },
];

export const PRODUCT_CURRENCY_OPTIONS = [
  { value: 'XOF', label: 'XOF' },
  { value: 'XAF', label: 'XAF' },
  { value: 'GNF', label: 'GNF' },
];

// --- Rôles & profils ---------------------------------------------------------
export const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super admin',
  dg: 'Directeur général',
  comptable: 'Comptable',
  caissier: 'Caissier',
  agent: 'Agent de crédit',
  recouvrement: 'Agent de recouvrement',
  comite: 'Comité de crédit',
  risques: 'Risques & conformité',
  chef_agence: "Chef d'agence",
};

export const ROLE_OPTIONS = [
  'dg',
  'comptable',
  'caissier',
  'agent',
  'recouvrement',
  'comite',
  'risques',
  'chef_agence',
];

// --- Produits ----------------------------------------------------------------
export const PRODUCT_TYPE_LABEL: Record<string, string> = {
  credit_individuel: 'Crédit individuel',
  credit_groupe: 'Crédit groupe',
  credit_micro_entreprise: 'Micro-entreprise',
  epargne: 'Épargne',
  tontine: 'Tontine',
  compose: 'Produit composé',
};

export const PRODUCT_TYPE_OPTIONS = [
  'credit_individuel',
  'credit_groupe',
  'credit_micro_entreprise',
  'epargne',
  'tontine',
  'compose',
];

// --- Intégrations (US-P-08) --------------------------------------------------
export interface IntegrationRow {
  id: string;
  provider: string;
  category: string;
  environment: 'sandbox' | 'production';
  status: 'configured' | 'tested' | 'active' | 'suspended';
  merchant: string;
}

export const DEMO_INTEGRATIONS: IntegrationRow[] = [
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

export function integrationTone(s: IntegrationRow['status']): BadgeTone {
  return s === 'active'
    ? 'success'
    : s === 'tested'
      ? 'success'
      : s === 'suspended'
        ? 'danger'
        : 'neutral';
}

export const INTEGRATION_COLUMNS: Column<IntegrationRow>[] = [
  { key: 'provider', header: 'Fournisseur', render: r => r.provider },
  { key: 'category', header: 'Catégorie', render: r => <Badge tone="neutral">{r.category}</Badge> },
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

// --- Imports de migration initiale (US-P-10) --------------------------------
export interface ImportRow {
  id: string;
  filename: string;
  type: string;
  total: number;
  imported: number;
  errors: number;
  status: 'termine' | 'partiel' | 'echec';
}

export const DEMO_IMPORTS: ImportRow[] = [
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

export function importTone(s: ImportRow['status']): BadgeTone {
  return s === 'termine' ? 'success' : s === 'partiel' ? 'warning' : 'danger';
}

export const IMPORT_COLUMNS: Column<ImportRow>[] = [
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

// --- Supervision & support (SP20 — US-P-25/26) ------------------------------
export interface SupervisionRow {
  id: string;
  code: string;
  status: string;
  users: number;
  contracts: number;
  impaye: string;
  derniereActivite: string;
}

export const DEMO_SUPERVISION: SupervisionRow[] = [
  {
    id: 'S1',
    code: 'SOLEIL',
    status: 'actif',
    users: 14,
    contracts: 847,
    impaye: '0 FCFA',
    derniereActivite: 'il y a 12 min',
  },
  {
    id: 'S2',
    code: 'KAFO',
    status: 'essai',
    users: 6,
    contracts: 42,
    impaye: '—',
    derniereActivite: 'il y a 2 h',
  },
  {
    id: 'S3',
    code: 'BAOBAB',
    status: 'actif',
    users: 9,
    contracts: 512,
    impaye: '1 250 000 FCFA',
    derniereActivite: 'il y a 3 j',
  },
  {
    id: 'S4',
    code: 'NILO',
    status: 'suspendu',
    users: 5,
    contracts: 231,
    impaye: '3 480 000 FCFA',
    derniereActivite: 'il y a 12 j',
  },
];

export const SUPERVISION_COLUMNS: Column<SupervisionRow>[] = [
  {
    key: 'code',
    header: 'Opérateur',
    render: r => <span className="font-medium text-slate-200">{r.code}</span>,
  },
  {
    key: 'status',
    header: 'État',
    render: r => (
      <Badge tone={r.status === 'actif' ? 'success' : r.status === 'essai' ? 'warning' : 'danger'}>
        {r.status}
      </Badge>
    ),
  },
  { key: 'users', header: 'Utilisateurs', render: r => r.users },
  { key: 'contracts', header: 'Contrats actifs', render: r => r.contracts },
  { key: 'impaye', header: 'Impayé facturation', render: r => r.impaye },
  {
    key: 'derniereActivite',
    header: 'Dernière activité',
    render: r => <span className="text-slate-400">{r.derniereActivite}</span>,
  },
];

export interface SupportSessionRow {
  id: string;
  tenant: string;
  agent: string;
  motif: string;
  fin: string;
  status: 'active' | 'cloturee';
}

export const DEMO_SUPPORT_SESSIONS: SupportSessionRow[] = [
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

export const SUPPORT_COLUMNS: Column<SupportSessionRow>[] = [
  {
    key: 'tenant',
    header: 'Opérateur',
    render: r => <span className="font-medium text-slate-200">{r.tenant}</span>,
  },
  { key: 'agent', header: 'Agent', render: r => <span className="text-slate-400">{r.agent}</span> },
  { key: 'motif', header: 'Motif', render: r => r.motif },
  {
    key: 'fin',
    header: 'Fin / clôture',
    render: r => <span className="text-slate-400">{r.fin}</span>,
  },
  {
    key: 'status',
    header: 'Statut',
    render: r => <Badge tone={r.status === 'active' ? 'brand' : 'neutral'}>{r.status}</Badge>,
  },
];
