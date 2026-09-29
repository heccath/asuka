'use client';

// Fiche opérateur (P1) : header + barre de sections horizontale, chaque
// section étant une vraie URL (?section=...) — zéro onglet imbriqué.
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';

import { useSession } from '../../../../components/auth/AuthGate';
import { Badge, Card } from '../../../../components/ui';
import { LoadingPanel } from '../../../../components/ui/Loader';
import { ApiError } from '../../../../lib/api';
import { fetchTenants } from '../../../../lib/platform-operators';
import { DEMO_TENANTS, type TenantRow } from '../shared';

import { BillingSection } from './sections/billing';
import { ConfigurationSection } from './sections/configuration';
import { ImportsSection } from './sections/imports';
import { IntegrationsSection } from './sections/integrations';
import { OverviewSection } from './sections/overview';
import { ProductsSection } from './sections/products';
import { RolesSection } from './sections/roles';
import { StructureSection } from './sections/structure';
import { SupportSection } from './sections/support';
import { UsersSection } from './sections/users';

const SECTIONS = [
  { id: 'apercu', label: 'Aperçu' },
  { id: 'configuration', label: 'Configuration' },
  { id: 'structure', label: 'Structure' },
  { id: 'roles', label: 'Rôles & profils' },
  { id: 'utilisateurs', label: 'Utilisateurs' },
  { id: 'produits', label: 'Produits' },
  { id: 'integrations', label: 'Intégrations' },
  { id: 'imports', label: 'Imports' },
  { id: 'facturation', label: 'Facturation' },
  { id: 'support', label: 'Support' },
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];

export default function TenantDetailPage() {
  return (
    <Suspense
      fallback={<p className="px-6 py-8 text-sm text-slate-400">Chargement de l&apos;opérateur…</p>}
    >
      <TenantDetailInner />
    </Suspense>
  );
}

function TenantDetailInner() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { isDemo } = useSession();
  const id = params?.id ?? '';
  const section = (searchParams.get('section') as SectionId | null) ?? 'apercu';
  const active = SECTIONS.some(s => s.id === section) ? section : 'apercu';

  const [row, setRow] = useState<TenantRow | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      setError(null);
      if (isDemo) {
        const found = DEMO_TENANTS.find(t => t.id === id);
        setRow(
          found ?? {
            id,
            code: id.toUpperCase(),
            name: `Opérateur ${id.toUpperCase()}`,
            country: 'SN',
            currency: 'XOF',
            status: 'essai',
            products: 3,
            users: 0,
          }
        );
        return;
      }
      try {
        const list = await fetchTenants();
        if (cancelled) return;
        const found = list.find(t => t.id === id);
        if (!found) {
          setNotFound(true);
          return;
        }
        setRow({
          id: found.id,
          code: found.code,
          name: found.name,
          country: found.country,
          currency: found.base_currency,
          status: (found.status as TenantRow['status']) ?? 'essai',
          products: found.products,
          users: found.users,
          legalName: found.legal_name,
          sigle: found.sigle,
          city: found.city,
          region: found.region,
          headquartersAddress: found.headquarters_address,
          contactPhone: found.contact_phone,
          contactEmail: found.contact_email,
          website: found.website,
          directorName: found.director_name,
          logoUrl: found.logo_url,
          primaryColor: found.primary_color,
        });
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Chargement de l’opérateur impossible.');
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, isDemo]);

  const sectionContent: Record<SectionId, ReactNode> = {
    apercu: <OverviewSection tenant={row} />,
    configuration: <ConfigurationSection tenant={row} />,
    structure: <StructureSection tenant={row} />,
    roles: <RolesSection tenant={row} />,
    utilisateurs: <UsersSection tenant={row} />,
    produits: <ProductsSection tenant={row} />,
    integrations: <IntegrationsSection />,
    imports: <ImportsSection />,
    facturation: <BillingSection tenantCode={row?.code} />,
    support: <SupportSection tenant={row} />,
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <Link
        href="/pf/operateurs"
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-400 transition-colors hover:text-slate-200"
      >
        <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M12.79 5.23a.75.75 0 0 1-.02 1.06L8.83 10l3.94 3.71a.75.75 0 1 1-1.04 1.08l-4.5-4.25a.75.75 0 0 1 0-1.08l4.5-4.25a.75.75 0 0 1 1.06.02Z"
            clipRule="evenodd"
          />
        </svg>
        Opérateurs
      </Link>

      {notFound ? (
        <Card>
          <p className="px-2.5 py-3 text-sm text-slate-400">
            Opérateur introuvable — il a peut-être été supprimé.
          </p>
          <button
            type="button"
            onClick={() => router.push('/pf/operateurs')}
            className="text-primary-300 px-2.5 pb-3 text-sm font-medium hover:underline"
          >
            Retour à la liste
          </button>
        </Card>
      ) : error ? (
        <Card>
          <p
            role="alert"
            className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
          >
            {error}
          </p>
        </Card>
      ) : row ? (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <div className="min-w-0">
              <p className="text-primary-300 text-xs font-semibold tracking-widest uppercase">
                Opérateur
              </p>
              <h1 className="font-display truncate text-2xl font-semibold tracking-tight text-slate-100">
                {row.code} — {row.name}
              </h1>
            </div>
            <Badge
              tone={
                row.status === 'actif' ? 'success' : row.status === 'essai' ? 'warning' : 'danger'
              }
            >
              {row.status}
            </Badge>
            <span className="text-xs text-slate-400">
              {row.country} · {row.currency} · {row.users} utilisateurs · {row.products} produits
            </span>
          </div>

          <nav
            aria-label="Sections de l'opérateur"
            className="-mx-1 mb-6 flex scrollbar-none gap-1 overflow-x-auto rounded-2xl border border-white/10 bg-slate-950 px-1 py-1"
          >
            {SECTIONS.map(s => {
              const isActive = s.id === active;
              return (
                <Link
                  key={s.id}
                  href={`/pf/operateurs/${id}?section=${s.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  className={`shrink-0 rounded-xl px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-primary-600 text-white shadow-sm'
                      : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100'
                  }`}
                >
                  {s.label}
                </Link>
              );
            })}
          </nav>

          {sectionContent[active]}
        </>
      ) : (
        <LoadingPanel
          tall={false}
          label="Chargement de l'opérateur…"
          hint="Aperçu, structure, profils, utilisateurs"
        />
      )}
    </div>
  );
}
