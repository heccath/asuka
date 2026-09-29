'use client';

// Console plateforme (SC-PF-01 → 06 — Sprint 16, US-P-01 → 06) : liste des
// opérateurs (tenants), création guidée en stepper (Identité → Comptes admin →
// Produits standards → Récapitulatif), puis fiche opérateur par section.
'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  PageHeader,
  Select,
  StatCard,
  type Column,
} from '../../../components/ui';
import { DetailGrid, RowAction } from '../../../components/ui/DetailGrid';
import { ApiError } from '../../../lib/api';
import {
  createOperatorApi,
  createTenantProductApi,
  fetchPlatformBilling,
  fetchTenants,
  updateTenantStatusApi,
} from '../../../lib/platform-operators';

import {
  COUNTRY_OPTIONS,
  CURRENCY_OPTIONS,
  DEMO_TENANTS,
  PRODUCT_TYPE_LABEL,
  PRODUCT_TYPE_OPTIONS,
  type TenantRow,
} from './shared';

interface Step {
  title: string;
}

const STEPS: Step[] = [
  { title: 'Identité' },
  { title: 'Comptes admin' },
  { title: 'Produits standards' },
  { title: 'Récapitulatif' },
];

export default function OperatorsPage() {
  const router = useRouter();
  const { isDemo } = useSession();
  const [tenants, setTenants] = useState<TenantRow[]>(isDemo ? DEMO_TENANTS : []);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [tenantsError, setTenantsError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'tous' | TenantRow['status']>('tous');
  const [billingCa, setBillingCa] = useState(0);
  const [statusTarget, setStatusTarget] = useState<TenantRow | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusSent, setStatusSent] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Stepper de création (P3).
  const [stepperOpen, setStepperOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [country, setCountry] = useState('SN');
  const [currency, setCurrency] = useState('XOF');
  const [adminFirstName, setAdminFirstName] = useState('');
  const [adminLastName, setAdminLastName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [stdProducts, setStdProducts] = useState({ MCI: true, EPN: true, TON: true });
  const [customProduct, setCustomProduct] = useState({
    code: '',
    name: '',
    type: 'credit_individuel',
    rate: '',
  });

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const [list, billing] = await Promise.all([fetchTenants(), fetchPlatformBilling()]);
        if (cancelled) return;
        setTenants(
          list.map(t => ({
            id: t.id,
            code: t.code,
            name: t.name,
            country: t.country,
            currency: t.base_currency,
            status: (t.status as TenantRow['status']) ?? 'essai',
            products: t.products,
            users: t.users,
            legalName: t.legal_name,
            sigle: t.sigle,
            city: t.city,
            region: t.region,
            headquartersAddress: t.headquarters_address,
            contactPhone: t.contact_phone,
            contactEmail: t.contact_email,
            website: t.website,
            directorName: t.director_name,
            logoUrl: t.logo_url,
            primaryColor: t.primary_color,
          }))
        );
        setBillingCa(billing.totals.ca_abonnements);
        setLiveLoaded(true);
      } catch (err) {
        if (cancelled) return;
        setTenantsError(
          err instanceof ApiError ? err.message : 'Chargement des opérateurs impossible.'
        );
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  const refreshTenants = async () => {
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
          products: t.products,
          users: t.users,
          legalName: t.legal_name,
          city: t.city,
          region: t.region,
          headquartersAddress: t.headquarters_address,
          contactPhone: t.contact_phone,
          contactEmail: t.contact_email,
          website: t.website,
          directorName: t.director_name,
          logoUrl: t.logo_url,
          primaryColor: t.primary_color,
        }))
      );
      return list;
    } catch (err) {
      setTenantsError(
        err instanceof ApiError ? err.message : 'Rechargement des opérateurs impossible.'
      );
      return [];
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tenants.filter(t => {
      if (filterStatus !== 'tous' && t.status !== filterStatus) return false;
      if (!q) return true;
      return (
        t.code.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.country.toLowerCase().includes(q)
      );
    });
  }, [tenants, search, filterStatus]);

  const openStepper = () => {
    setStep(0);
    setCode('');
    setName('');
    setCountry('SN');
    setCurrency('XOF');
    setAdminEmail('');
    setAdminPassword('');
    setStdProducts({ MCI: true, EPN: true, TON: true });
    setCustomProduct({ code: '', name: '', type: 'credit_individuel', rate: '' });
    setCreateError(null);
    setStepperOpen(true);
  };

  const create = async () => {
    setCreateBusy(true);
    setCreateError(null);
    try {
      let tenantId: string;
      if (isDemo) {
        tenantId = `T${Date.now()}`;
        setTenants(prev => [
          ...prev,
          {
            id: tenantId,
            code: code.trim().toUpperCase(),
            name: name.trim(),
            country,
            currency,
            status: 'essai',
            products: 3,
            users: 1,
          },
        ]);
      } else {
        const created = await createOperatorApi({
          code: code.trim(),
          name: name.trim(),
          country,
          currency,
          adminEmail: adminEmail.trim(),
          adminPassword,
          adminFirstName: adminFirstName.trim(),
          adminLastName: adminLastName.trim(),
        });
        tenantId = created.tenant_id;
        if (customProduct.code.trim() && customProduct.name.trim()) {
          try {
            await createTenantProductApi(tenantId, {
              code: customProduct.code.trim(),
              name: customProduct.name.trim(),
              type: customProduct.type,
              currency,
              params: customProduct.rate
                ? { taux_mensuel: String(Number(customProduct.rate) / 100) }
                : {},
              fees: [],
            });
          } catch {
            // Le produit standard reste provisionné — le produit custom est optionnel.
          }
        }
        await refreshTenants();
      }
      setStepperOpen(false);
      router.push(`/pf/operateurs/${tenantId}`);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Création impossible — réessayez.');
    } finally {
      setCreateBusy(false);
    }
  };

  const confirmStatus = async () => {
    if (!statusTarget) return;
    setStatusBusy(true);
    setStatusError(null);
    setStatusSent(false);
    try {
      const next = statusTarget.status === 'suspendu' ? 'actif' : 'suspendu';
      if (!isDemo) {
        await updateTenantStatusApi(statusTarget.id, next);
      }
      setTenants(prev => prev.map(t => (t.id === statusTarget.id ? { ...t, status: next } : t)));
      setStatusSent(true);
      setTimeout(() => setStatusTarget(null), 1400);
    } catch (err) {
      setStatusError(
        err instanceof ApiError ? err.message : 'Changement de statut impossible — réessayez.'
      );
    } finally {
      setStatusBusy(false);
    }
  };

  const tenantColumns: Column<TenantRow>[] = [
    { key: 'code', header: 'Code', render: row => row.code },
    {
      key: 'name',
      header: 'Opérateur',
      sortable: true,
      render: row => <span className="font-medium">{row.name}</span>,
    },
    { key: 'country', header: 'Pays', render: row => row.country },
    { key: 'currency', header: 'Devise', render: row => row.currency },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge
          tone={row.status === 'actif' ? 'success' : row.status === 'essai' ? 'warning' : 'danger'}
        >
          {row.status}
        </Badge>
      ),
    },
    { key: 'products', header: 'Produits', render: row => row.products },
    { key: 'users', header: 'Utilisateurs', render: row => row.users },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => (
        <RowAction
          label={row.status === 'suspendu' ? 'Réactiver' : 'Suspendre'}
          tone={row.status === 'suspendu' ? 'neutral' : 'danger'}
          onClick={() => {
            setStatusTarget(row);
            setStatusSent(false);
            setStatusError(null);
          }}
        >
          <svg aria-hidden className="size-3.5" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M10 2a.75.75 0 0 1 .75.75v6.94l1.97-1.97a.75.75 0 1 1 1.06 1.06l-3.25 3.25a.75.75 0 0 1-1.06 0L6.22 8.78a.75.75 0 1 1 1.06-1.06l1.97 1.97V2.75A.75.75 0 0 1 10 2ZM4 13.25a.75.75 0 0 1 .75.75v1.25c0 .14.11.25.25.25h10a.25.25 0 0 0 .25-.25V14a.75.75 0 0 1 1.5 0v1.25A1.75 1.75 0 0 1 15 17H5a1.75 1.75 0 0 1-1.75-1.75V14A.75.75 0 0 1 4 13.25Z"
              clipRule="evenodd"
            />
          </svg>
        </RowAction>
      ),
    },
  ];

  const canNext = (): boolean => {
    if (step === 0) return Boolean(code.trim() && name.trim());
    if (step === 1) return Boolean(adminEmail.trim() && adminPassword);
    return true;
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="mb-6">
        <PageHeader
          eyebrow="Console plateforme"
          title="Opérateurs & onboarding"
          description="Créer et piloter les IMF de la plateforme : cliquez sur un opérateur pour ouvrir sa fiche (configuration, comptes, produits…)."
        />
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          label="Opérateurs actifs"
          value={String(tenants.filter(t => t.status === 'actif').length)}
        />
        <StatCard
          label="Onboarding en cours"
          value={String(tenants.filter(t => t.status === 'essai').length)}
        />
        <StatCard
          label="CA abonnements (mois)"
          value={
            billingCa > 0
              ? new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(billingCa) +
                ' FCFA'
              : isDemo
                ? '4,2 M FCFA'
                : '0 FCFA'
          }
        />
      </div>

      <div className="mt-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="w-56"
              placeholder="Rechercher (code, nom, pays)…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              aria-label="Rechercher un opérateur"
            />
            <Select
              className="w-40"
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value as 'tous' | TenantRow['status'])}
              options={[
                { value: 'tous', label: 'Tous les statuts' },
                { value: 'actif', label: 'Actifs' },
                { value: 'essai', label: 'En essai' },
                { value: 'suspendu', label: 'Suspendus' },
              ]}
              aria-label="Filtrer par statut"
            />
          </div>
          <Button variant="primary" onClick={openStepper}>
            + Nouvel opérateur
          </Button>
        </div>

        {tenantsError ? (
          <p
            role="alert"
            className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
          >
            {tenantsError}
          </p>
        ) : null}

        <Card>
          <DataTable
            columns={tenantColumns}
            data={filtered}
            rowKey={r => r.id}
            onRowClick={row => {
              void router.push(`/pf/operateurs/${row.id}`);
            }}
            emptyMessage={
              isDemo || liveLoaded
                ? 'Aucun opérateur ne correspond — créez-en un ou ajustez le filtre.'
                : 'Chargement…'
            }
          />
        </Card>
      </div>

      {/* Stepper de création (P3) */}
      <Modal
        open={stepperOpen}
        onClose={() => setStepperOpen(false)}
        size="lg"
        title="Nouvel opérateur"
        description={`Étape ${step + 1} / ${STEPS.length} — ${STEPS[step].title}`}
        footer={
          <>
            {step > 0 ? (
              <Button variant="secondary" onClick={() => setStep(s => s - 1)}>
                Précédent
              </Button>
            ) : null}
            {step < STEPS.length - 1 ? (
              <Button variant="primary" disabled={!canNext()} onClick={() => setStep(s => s + 1)}>
                Suivant
              </Button>
            ) : (
              <Button
                variant="primary"
                isLoading={createBusy}
                disabled={
                  createBusy ||
                  !code.trim() ||
                  !name.trim() ||
                  (!isDemo && (!adminEmail.trim() || !adminPassword))
                }
                onClick={() => void create()}
              >
                Créer l&apos;opérateur
              </Button>
            )}
          </>
        }
      >
        <div className="mb-4 flex gap-1.5">
          {STEPS.map((s, i) => (
            <div
              key={s.title}
              className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-primary-600' : 'bg-slate-200'}`}
            />
          ))}
        </div>

        {createError ? (
          <p
            role="alert"
            className="border-danger/20 bg-danger-bg text-danger mb-4 rounded-xl border px-3 py-2 text-sm font-medium"
          >
            {createError}
          </p>
        ) : null}

        {step === 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Input
              label="Code"
              placeholder="EX: SOLARA"
              value={code}
              onChange={e => setCode(e.target.value)}
              hint="Identifiant unique de l'opérateur (immuable)."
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
              options={COUNTRY_OPTIONS}
            />
            <Select
              label="Devise fonctionnelle"
              value={currency}
              onChange={e => setCurrency(e.target.value)}
              options={CURRENCY_OPTIONS}
            />
          </div>
        ) : null}

        {step === 1 ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Input
              label="Nom (famille)"
              placeholder="ex. Ndiaye"
              value={adminLastName}
              onChange={e => setAdminLastName(e.target.value)}
              autoComplete="family-name"
            />
            <Input
              label="Prénom(s)"
              placeholder="ex. Mamadou"
              value={adminFirstName}
              onChange={e => setAdminFirstName(e.target.value)}
              autoComplete="given-name"
            />
            <Input
              label="Email administrateur"
              placeholder="admin@operateur.imf"
              value={adminEmail}
              onChange={e => setAdminEmail(e.target.value)}
              hint="Super admin de l'opérateur (connexion sur le portail)."
            />
            <Input
              label="Mot de passe"
              type="password"
              placeholder="8 caractères minimum"
              value={adminPassword}
              onChange={e => setAdminPassword(e.target.value)}
            />
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-medium text-slate-300">
                Catalogue standard provisionné à la création
              </p>
              <div className="flex flex-wrap gap-2">
                {(['MCI', 'EPN', 'TON'] as const).map(p => (
                  <label
                    key={p}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      stdProducts[p]
                        ? 'border-primary-300 bg-primary-500/10 text-primary-300'
                        : 'border-white/10 bg-slate-950 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={stdProducts[p]}
                      onChange={() => setStdProducts(prev => ({ ...prev, [p]: !prev[p] }))}
                      className="accent-primary-600"
                    />
                    {p === 'MCI' ? 'Micro-crédit individuel' : p === 'EPN' ? 'Épargne' : 'Tontine'}{' '}
                    ({p})
                  </label>
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 p-4">
              <p className="mb-3 text-sm font-medium text-slate-300">
                Produit personnalisé (optionnel)
              </p>
              <div className="grid gap-4 md:grid-cols-2">
                <Input
                  label="Code"
                  placeholder="CRED-EXPR"
                  value={customProduct.code}
                  onChange={e => setCustomProduct({ ...customProduct, code: e.target.value })}
                />
                <Input
                  label="Nom"
                  placeholder="Crédit express"
                  value={customProduct.name}
                  onChange={e => setCustomProduct({ ...customProduct, name: e.target.value })}
                />
                <Select
                  label="Type"
                  value={customProduct.type}
                  onChange={e => setCustomProduct({ ...customProduct, type: e.target.value })}
                  options={PRODUCT_TYPE_OPTIONS.map(t => ({
                    value: t,
                    label: PRODUCT_TYPE_LABEL[t] ?? t,
                  }))}
                />
                <Input
                  label="Taux mensuel (%)"
                  placeholder="3"
                  value={customProduct.rate}
                  onChange={e => setCustomProduct({ ...customProduct, rate: e.target.value })}
                />
              </div>
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <DetailGrid
            items={[
              ['Code', code.trim().toUpperCase()],
              ['Nom légal', name.trim()],
              ['Pays / devise', `${country} · ${currency}`],
              ['Admin', adminEmail.trim()],
              [
                'Catalogue standard',
                Object.entries(stdProducts)
                  .filter(([, v]) => v)
                  .map(([k]) => k)
                  .join(', ') || 'aucun',
              ],
              [
                'Produit personnalisé',
                customProduct.code.trim()
                  ? `${customProduct.code.trim().toUpperCase()} — ${customProduct.name.trim()}`
                  : 'aucun',
              ],
            ]}
          />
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
                isLoading={statusBusy}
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
              <p
                role="alert"
                className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
              >
                {statusError}
              </p>
            ) : null}
            {statusSent ? (
              <p
                role="status"
                className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
              >
                Statut mis à jour — audit tracé.
              </p>
            ) : null}
            <DetailGrid
              items={[
                ['Opérateur', statusTarget.name],
                ['Code', statusTarget.code],
                ['Statut actuel', statusTarget.status],
                ['Utilisateurs', String(statusTarget.users)],
              ]}
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
