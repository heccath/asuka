// Épargne (US-C-35, P3 — point-systeme-complet.md) : comptes d'épargne clients,
// soldes et retrait. Branché sur /api/v1/savings/accounts + withdraw en mode
// réel ; données de démonstration en repli.
'use client';

import { useEffect, useState } from 'react';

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
import { ApiError } from '../../../lib/api';
import {
  fetchSavingsAccounts,
  withdrawSavingsApi,
  type ApiSavingsAccount,
} from '../../../lib/savings';

interface CompteRow {
  id: string;
  client: string;
  produit: string;
  solde: number;
  depotsMois: number;
  retraitsMois: number;
  statut: 'actif' | 'bloque' | 'cloture';
}

const DEMO_COMPTES: CompteRow[] = [
  {
    id: 'EP-401',
    client: 'DIALLO Awa',
    produit: 'Épargne libre',
    solde: 240_000,
    depotsMois: 75_000,
    retraitsMois: 0,
    statut: 'actif',
  },
  {
    id: 'EP-402',
    client: 'SARR Oumar',
    produit: 'Épargne programmée',
    solde: 480_000,
    depotsMois: 100_000,
    retraitsMois: 0,
    statut: 'actif',
  },
  {
    id: 'EP-403',
    client: 'BA Fatou',
    produit: 'Épargne libre',
    solde: 95_000,
    depotsMois: 25_000,
    retraitsMois: 40_000,
    statut: 'actif',
  },
  {
    id: 'EP-404',
    client: 'KANE Moussa',
    produit: 'Dépôt à terme',
    solde: 1_200_000,
    depotsMois: 0,
    retraitsMois: 0,
    statut: 'bloque',
  },
  {
    id: 'EP-405',
    client: 'FALL Ndèye',
    produit: 'Épargne libre',
    solde: 0,
    depotsMois: 0,
    retraitsMois: 120_000,
    statut: 'cloture',
  },
];

const STATUS_META: Record<
  CompteRow['statut'],
  { label: string; tone: 'success' | 'warning' | 'neutral' }
> = {
  actif: { label: 'Actif', tone: 'success' },
  bloque: { label: 'Bloqué', tone: 'warning' },
  cloture: { label: 'Clôturé', tone: 'neutral' },
};

const fmt = (n: number): string => n.toLocaleString('fr-FR') + ' FCFA';

export default function EpargnePage() {
  const { isDemo } = useSession();
  const [comptes, setComptes] = useState<CompteRow[]>(DEMO_COMPTES);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<CompteRow | null>(null);
  const [withdrawMontant, setWithdrawMontant] = useState('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawSent, setWithdrawSent] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const accounts: ApiSavingsAccount[] = await fetchSavingsAccounts();
        setComptes(
          accounts.map(a => ({
            id: a.id,
            client: a.clientName ?? a.accountNo,
            produit: 'Épargne',
            solde: Number(a.balance),
            depotsMois: 0,
            retraitsMois: 0,
            statut: a.status === 'actif' ? 'actif' : 'cloture',
          }))
        );
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les comptes.');
      }
    })();
  }, [isDemo]);

  const openWithdraw = (row: CompteRow) => {
    setWithdrawTarget(row);
    setWithdrawMontant('');
    setWithdrawSent(false);
    setWithdrawError(null);
  };

  const confirmWithdraw = async () => {
    if (!withdrawTarget) return;
    const amount = Number(withdrawMontant);
    if (!Number.isFinite(amount) || amount <= 0) return;
    setWithdrawBusy(true);
    setWithdrawError(null);
    try {
      if (!isDemo) {
        await withdrawSavingsApi(withdrawTarget.id, amount);
        setComptes(prev =>
          prev.map(c => (c.id === withdrawTarget.id ? { ...c, solde: c.solde - amount } : c))
        );
      } else {
        setComptes(prev =>
          prev.map(c => (c.id === withdrawTarget.id ? { ...c, solde: c.solde - amount } : c))
        );
      }
      setWithdrawSent(true);
      setTimeout(() => setWithdrawTarget(null), 1400);
    } catch (err) {
      setWithdrawError(err instanceof ApiError ? err.message : 'Retrait impossible — réessayez.');
    } finally {
      setWithdrawBusy(false);
    }
  };

  const columns: Column<CompteRow>[] = [
    {
      key: 'client',
      header: 'Client',
      sortable: true,
      render: row => <span className="font-medium">{row.client}</span>,
    },
    { key: 'produit', header: 'Produit', render: row => row.produit },
    {
      key: 'solde',
      header: 'Solde',
      align: 'right',
      sortable: true,
      render: row => <span className="tabular font-medium">{fmt(row.solde)}</span>,
    },
    {
      key: 'depotsMois',
      header: 'Dépôts (mois)',
      align: 'right',
      render: row => <span className="tabular text-success">{fmt(row.depotsMois)}</span>,
    },
    {
      key: 'retraitsMois',
      header: 'Retraits (mois)',
      align: 'right',
      render: row => <span className="tabular text-danger">{fmt(row.retraitsMois)}</span>,
    },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · IMF Dakar"
        title="Épargne"
        description={
          <>
            Comptes d&apos;épargne clients — clic sur une ligne pour retirer.{' '}
            {liveLoaded
              ? 'Synchronisé avec l’API.'
              : isDemo
                ? 'Mode démo : données fictives.'
                : 'Chargement…'}
          </>
        }
      />

      {error ? (
        <p
          role="alert"
          className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Épargne collectée"
          value={fmt(comptes.reduce((s, c) => s + c.solde, 0))}
          delta={isDemo ? { value: '+1,8 %', direction: 'up', positive: true } : undefined}
          hint="solde total"
          tone="brand"
        />
        <StatCard
          label="Comptes actifs"
          value={String(comptes.filter(c => c.statut === 'actif').length)}
          delta={isDemo ? { value: '+12', direction: 'up', positive: true } : undefined}
          hint={isDemo ? 'vs mois dernier' : 'tous comptes'}
          tone="success"
        />
        <StatCard
          label="Dépôts (mois)"
          value={isDemo ? '684 000 FCFA' : '—'}
          hint={isDemo ? 'tous comptes' : 'non exposé par l’API'}
          tone="neutral"
        />
        <StatCard
          label="Retraits (mois)"
          value={isDemo ? '160 000 FCFA' : '—'}
          hint={isDemo ? 'tous comptes' : 'non exposé par l’API'}
          tone="warning"
        />
      </div>

      <Card
        title="Comptes d'épargne"
        subtitle={`${comptes.length} compte(s) — clic sur une ligne pour retirer`}
      >
        <DataTable
          columns={columns}
          data={comptes}
          rowKey={r => r.id}
          onRowClick={row => openWithdraw(row)}
        />
      </Card>

      {/* Retrait d'épargne */}
      <Modal
        open={withdrawTarget !== null}
        onClose={() => setWithdrawTarget(null)}
        title={withdrawTarget ? `Retrait — ${withdrawTarget.client}` : 'Retrait'}
        description={
          withdrawTarget
            ? `Solde disponible : ${fmt(withdrawTarget.solde)} (montant bloqué déduit).`
            : undefined
        }
        footer={
          withdrawTarget ? (
            <>
              <Button variant="secondary" onClick={() => setWithdrawTarget(null)}>
                Annuler
              </Button>
              <Button
                disabled={
                  !withdrawMontant ||
                  Number(withdrawMontant) <= 0 ||
                  Number(withdrawMontant) > withdrawTarget.solde ||
                  withdrawBusy
                }
                isLoading={withdrawBusy}
                onClick={() => void confirmWithdraw()}
              >
                Retirer
              </Button>
            </>
          ) : null
        }
      >
        {withdrawTarget ? (
          <div className="space-y-4">
            {withdrawError ? (
              <p
                role="alert"
                className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
              >
                {withdrawError}
              </p>
            ) : null}
            {withdrawSent ? (
              <p
                role="status"
                className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
              >
                Retrait enregistré — reçu généré, solde mis à jour.
              </p>
            ) : null}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Montant du retrait"
                type="number"
                min={0}
                prefix="FCFA"
                value={withdrawMontant}
                onChange={e => setWithdrawMontant(e.target.value)}
              />
              <Select
                label="Canal"
                defaultValue="guichet"
                options={[
                  { value: 'guichet', label: 'Guichet' },
                  { value: 'mobile_money', label: 'Mobile money' },
                  { value: 'virement', label: 'Virement' },
                ]}
              />
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
