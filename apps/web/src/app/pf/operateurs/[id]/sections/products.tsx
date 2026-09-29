'use client';

// Section Produits : catalogue de l'opérateur + création (migration 0032).
import { useEffect, useState } from 'react';

import { useSession } from '../../../../../components/auth/AuthGate';
import { Badge, Button, Card, DataTable, Input, Select } from '../../../../../components/ui';
import { ApiError } from '../../../../../lib/api';
import { createTenantProductApi, fetchTenantProducts } from '../../../../../lib/platform-operators';
import {
  PRODUCT_CURRENCY_OPTIONS,
  PRODUCT_TYPE_LABEL,
  PRODUCT_TYPE_OPTIONS,
  type TenantRow,
} from '../../shared';

interface ProductsSectionProps {
  tenant: TenantRow | null;
}

const DEMO_TENANT_PRODUCTS: Awaited<ReturnType<typeof fetchTenantProducts>> = [
  {
    id: 'P1',
    code: 'MCI',
    name: 'Micro-crédit individuel',
    type: 'credit_individuel',
    status: 'actif',
    currencies: ['XOF'],
    params: { montant_min: '25000', montant_max: '5000000', duree_max: '24', taux_mensuel: '0.03' },
    fees: [
      { fee_type: 'dossier', mode: 'forfait', value: '5000', imputation: 'client' },
      { fee_type: 'assurance', mode: 'pourcentage', value: '0.01', imputation: 'client' },
    ],
  },
  {
    id: 'P2',
    code: 'EPN',
    name: 'Épargne',
    type: 'epargne',
    status: 'actif',
    currencies: ['XOF'],
    params: {},
    fees: [],
  },
  {
    id: 'P3',
    code: 'TON',
    name: 'Tontine',
    type: 'tontine',
    status: 'actif',
    currencies: ['XOF'],
    params: {},
    fees: [],
  },
];

export function ProductsSection({ tenant }: ProductsSectionProps) {
  const { isDemo } = useSession();
  const [products, setProducts] = useState<Awaited<ReturnType<typeof fetchTenantProducts>>>(
    isDemo ? DEMO_TENANT_PRODUCTS : []
  );
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState('credit_individuel');
  const [currency, setCurrency] = useState('XOF');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [duration, setDuration] = useState('');
  const [rate, setRate] = useState('');
  const [feeDossier, setFeeDossier] = useState('');
  const [feeAssurance, setFeeAssurance] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!tenant) return;
    const t = tenant;
    if (isDemo) return;
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const prods = await fetchTenantProducts(t.id);
        if (!cancelled) setProducts(prods);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Chargement du catalogue impossible.');
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [tenant, isDemo]);

  if (!tenant) return null;

  const refresh = async () => {
    try {
      setProducts(await fetchTenantProducts(tenant.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Rechargement du catalogue impossible.');
    }
  };

  const create = async () => {
    setBusy(true);
    setSent(false);
    setError(null);
    try {
      const params: Record<string, string> = {};
      if (min) params.montant_min = min;
      if (max) params.montant_max = max;
      if (duration) params.duree_max = duration;
      if (rate) params.taux_mensuel = String(Number(rate) / 100);
      const fees: Array<{ fee_type: string; mode: string; value: number; imputation: string }> = [];
      if (feeDossier)
        fees.push({
          fee_type: 'dossier',
          mode: 'pourcentage',
          value: Number(feeDossier) / 100,
          imputation: 'client',
        });
      if (feeAssurance)
        fees.push({
          fee_type: 'assurance',
          mode: 'pourcentage',
          value: Number(feeAssurance) / 100,
          imputation: 'client',
        });
      if (!isDemo) {
        await createTenantProductApi(tenant.id, {
          code: code.trim(),
          name: name.trim(),
          type,
          currency,
          params,
          fees,
        });
        await refresh();
      } else {
        setProducts(prev => [
          ...prev,
          {
            id: `P${Date.now()}`,
            code: code.trim().toUpperCase(),
            name: name.trim(),
            type,
            status: 'actif',
            currencies: [currency],
            params,
            fees: fees.map(f => ({ ...f, value: String(f.value) })),
          } as (typeof products)[number],
        ]);
      }
      setCode('');
      setName('');
      setMin('');
      setMax('');
      setDuration('');
      setRate('');
      setFeeDossier('');
      setFeeAssurance('');
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Création du produit impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card title="Nouveau produit" subtitle="ajouté au catalogue de l'opérateur">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Input
            label="Code"
            placeholder="CRED-EXPR"
            value={code}
            onChange={e => setCode(e.target.value)}
          />
          <Input
            label="Nom"
            placeholder="Crédit express"
            value={name}
            onChange={e => setName(e.target.value)}
          />
          <Select
            label="Type"
            value={type}
            onChange={e => setType(e.target.value)}
            options={PRODUCT_TYPE_OPTIONS.map(t => ({
              value: t,
              label: PRODUCT_TYPE_LABEL[t] ?? t,
            }))}
          />
          <Select
            label="Devise"
            value={currency}
            onChange={e => setCurrency(e.target.value)}
            options={PRODUCT_CURRENCY_OPTIONS}
          />
          <Input
            label="Montant min (FCFA)"
            placeholder="50 000"
            value={min}
            onChange={e => setMin(e.target.value)}
          />
          <Input
            label="Montant max (FCFA)"
            placeholder="5 000 000"
            value={max}
            onChange={e => setMax(e.target.value)}
          />
          <Input
            label="Durée max (mois)"
            placeholder="24"
            value={duration}
            onChange={e => setDuration(e.target.value)}
          />
          <Input
            label="Taux mensuel (%)"
            placeholder="3"
            value={rate}
            onChange={e => setRate(e.target.value)}
          />
          <Input
            label="Frais de dossier (%)"
            placeholder="2"
            value={feeDossier}
            onChange={e => setFeeDossier(e.target.value)}
          />
          <Input
            label="Assurance (%)"
            placeholder="1"
            value={feeAssurance}
            onChange={e => setFeeAssurance(e.target.value)}
          />
        </div>
        {error ? (
          <p
            role="alert"
            className="border-danger/20 bg-danger-bg text-danger mt-4 rounded-xl border px-3 py-2 text-sm font-medium"
          >
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex items-center gap-3">
          <Button
            variant="primary"
            isLoading={busy}
            disabled={busy || !code.trim() || !name.trim()}
            onClick={() => void create()}
          >
            Créer le produit
          </Button>
          {sent ? <p className="text-sm text-emerald-600">✓ Produit ajouté au catalogue</p> : null}
        </div>
      </Card>

      <Card title="Catalogue de produits">
        <DataTable
          columns={[
            {
              key: 'code',
              header: 'Code',
              render: r => <span className="font-mono text-sm">{r.code}</span>,
            },
            {
              key: 'name',
              header: 'Produit',
              render: r => <span className="font-medium">{r.name}</span>,
            },
            { key: 'type', header: 'Type', render: r => PRODUCT_TYPE_LABEL[r.type] ?? r.type },
            {
              key: 'params',
              header: 'Paramètres',
              render: r => {
                const p = r.params;
                const parts: string[] = [];
                if (p.montant_min)
                  parts.push(`min ${Number(p.montant_min).toLocaleString('fr-FR')}`);
                if (p.montant_max)
                  parts.push(`max ${Number(p.montant_max).toLocaleString('fr-FR')}`);
                if (p.duree_max) parts.push(`${String(p.duree_max)} mois`);
                if (p.taux_mensuel) parts.push(`${Number(p.taux_mensuel) * 100} %/mois`);
                return parts.length > 0 ? (
                  <span className="text-xs text-slate-400">{parts.join(' · ')}</span>
                ) : (
                  <span className="text-xs text-slate-400">—</span>
                );
              },
            },
            {
              key: 'status',
              header: 'Statut',
              align: 'center',
              render: r => (
                <Badge tone={r.status === 'actif' ? 'success' : 'warning'}>{r.status}</Badge>
              ),
            },
          ]}
          data={products}
          rowKey={r => r.id}
          emptyMessage="Aucun produit — le catalogue standard (MCI, EPN, TON) est provisionné à la création."
        />
      </Card>
    </div>
  );
}
