// Épargne (plan-finalisation D2) : liste des comptes, ouverture, dépôt, retrait,
// transfert, blocage, clôture et relevé. Chemin nominal : API réelle
// (/api/v1/savings/*) ; données fictives uniquement pour « Explorer la démo ».
'use client';

import { useEffect, useMemo, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { SavingsCalendar } from '../../../components/calendars/SavingsCalendar';
import {
  AccountActionModal,
  fcfa,
  type ActionKind,
  type RegisterOption,
} from '../../../components/epargne/AccountActionModal';
import { OpenAccountModal, type ClientOption } from '../../../components/epargne/OpenAccountModal';
import { Statement } from '../../../components/epargne/Statement';
import {
  Badge,
  Button,
  Card,
  DataTable,
  PageHeader,
  StatStrip,
  type Column,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { fetchCashRegisters } from '../../../lib/cash';
import { fetchClients } from '../../../lib/kyc';
import {
  fetchSavingsAccounts,
  fetchSavingsProducts,
  runSavingsInterestApi,
  type ApiSavingsAccount,
  type ApiSavingsProduct,
} from '../../../lib/savings';

const DEMO_ACCOUNTS: ApiSavingsAccount[] = [
  {
    id: 'demo-1',
    accountNo: 'EP-00000401',
    balance: '240000',
    blockedAmount: '0',
    status: 'actif',
    clientId: 'c1',
    clientName: 'DIALLO Awa',
    productName: 'Épargne libre',
  },
  {
    id: 'demo-2',
    accountNo: 'EP-00000404',
    balance: '1200000',
    blockedAmount: '300000',
    status: 'actif',
    clientId: 'c2',
    clientName: 'KANE Moussa',
    productName: 'Dépôt à terme',
  },
  {
    id: 'demo-3',
    accountNo: 'EP-00000405',
    balance: '0',
    blockedAmount: '0',
    status: 'cloture',
    clientId: 'c3',
    clientName: 'FALL Ndèye',
    productName: 'Épargne libre',
  },
];

export default function EpargnePage() {
  const { isDemo, permissions } = useSession();
  const can = (action: string): boolean =>
    permissions.some(p => p.module === 'epargne' && p.action === action);
  const canCreate = can('creer');
  const canExecute = can('executer');

  const [accounts, setAccounts] = useState<ApiSavingsAccount[]>(isDemo ? DEMO_ACCOUNTS : []);
  const [products, setProducts] = useState<ApiSavingsProduct[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [registers, setRegisters] = useState<RegisterOption[]>([]);
  const [loading, setLoading] = useState(!isDemo);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [openForm, setOpenForm] = useState(false);
  const [action, setAction] = useState<{ kind: ActionKind; id: string } | null>(null);
  const [statementId, setStatementId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [interestBusy, setInterestBusy] = useState(false);

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    fetchSavingsAccounts(true)
      .then(rows => {
        if (cancelled) return;
        setAccounts(rows);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError ? err.message : 'Impossible de charger les comptes d’épargne.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo, version]);

  // Référentiels de l'ouverture et des opérations au guichet (tolérants aux refus 403).
  useEffect(() => {
    if (isDemo) return;
    void fetchSavingsProducts()
      .then(setProducts)
      .catch(() => setProducts([]));
    void fetchClients()
      .then(rows =>
        setClients(
          rows
            .filter(c => c.kycStatus === 'valide')
            .map(c => ({
              id: c.id,
              label: [c.lastName, c.firstName].filter(Boolean).join(' ') || c.phone || c.id,
            }))
        )
      )
      .catch(() => setClients([]));
    void fetchCashRegisters()
      .then(rows =>
        setRegisters(rows.map(r => ({ id: r.id, name: r.name, open: r.status === 'ouverte' })))
      )
      .catch(() => setRegisters([]));
  }, [isDemo, version]);

  const visible = useMemo(
    () => accounts.filter(a => showClosed || a.status !== 'cloture'),
    [accounts, showClosed]
  );
  const activeAccounts = accounts.filter(a => a.status === 'actif');
  const total = activeAccounts.reduce((s, a) => s + Number(a.balance), 0);
  const blockedTotal = activeAccounts.reduce((s, a) => s + Number(a.blockedAmount), 0);
  const actionAccount = action ? (accounts.find(a => a.id === action.id) ?? null) : null;
  const statementAccount = statementId ? (accounts.find(a => a.id === statementId) ?? null) : null;

  const done = (message: string): void => {
    setNotice(message);
    setAction(null);
    setOpenForm(false);
    setVersion(v => v + 1);
  };

  const runInterest = async (): Promise<void> => {
    setInterestBusy(true);
    setError(null);
    try {
      const res = await runSavingsInterestApi();
      setNotice(
        res.accounts > 0
          ? `Intérêts du mois crédités sur ${res.accounts} compte(s) : ${fcfa(res.total)}.`
          : 'Les intérêts du mois ont déjà été crédités : rien de nouveau.'
      );
      setVersion(v => v + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Calcul des intérêts impossible.');
    } finally {
      setInterestBusy(false);
    }
  };

  const columns: Column<ApiSavingsAccount>[] = [
    {
      key: 'clientName',
      header: 'Client',
      sortable: true,
      render: r => (
        <div>
          <span className="font-medium">{r.clientName}</span>
          <span className="text-muted block text-xs">{r.accountNo}</span>
        </div>
      ),
    },
    { key: 'productName', header: 'Produit', render: r => r.productName ?? 'Épargne' },
    {
      key: 'balance',
      header: 'Solde',
      align: 'right',
      render: r => <span className="font-medium">{fcfa(Number(r.balance))}</span>,
    },
    {
      key: 'blockedAmount',
      header: 'Bloqué',
      align: 'right',
      render: r => (Number(r.blockedAmount) > 0 ? fcfa(Number(r.blockedAmount)) : '—'),
    },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: r =>
        r.status === 'actif' ? (
          <Badge tone="success">Actif</Badge>
        ) : (
          <Badge tone="neutral">Clôturé</Badge>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: r => {
        const live = r.status === 'actif' && !isDemo;
        const btn = (label: string, kind: ActionKind) => (
          <Button
            key={kind}
            size="sm"
            variant="secondary"
            onClick={() => setAction({ kind, id: r.id })}
            aria-label={`${label} — ${r.clientName}`}
          >
            {label}
          </Button>
        );
        return (
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setStatementId(r.id)}
              aria-label={`Relevé — ${r.clientName}`}
            >
              Relevé
            </Button>
            {live && canCreate ? btn('Déposer', 'depot') : null}
            {live && canExecute ? btn('Retirer', 'retrait') : null}
            {live && canExecute ? btn('Transférer', 'transfert') : null}
            {live && canExecute ? btn('Bloquer', 'blocage') : null}
            {live && canExecute && Number(r.blockedAmount) > 0
              ? btn('Débloquer', 'deblocage')
              : null}
            {live && canExecute ? btn('Clôturer', 'cloture') : null}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Épargne"
        title="Comptes d’épargne"
        description={
          isDemo
            ? 'Mode démo : données fictives, aucune action possible.'
            : 'Ouverture, dépôts, retraits, transferts, blocages et clôtures, tous comptabilisés.'
        }
        actions={
          !isDemo ? (
            <>
              {canExecute ? (
                <Button
                  variant="secondary"
                  isLoading={interestBusy}
                  onClick={() => void runInterest()}
                >
                  Créditer les intérêts du mois
                </Button>
              ) : null}
              {canCreate ? (
                <Button onClick={() => setOpenForm(true)}>Ouvrir un compte</Button>
              ) : null}
            </>
          ) : null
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
      {notice ? (
        <p
          role="status"
          className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}

      <StatStrip
        ariaLabel="Indicateurs de l’épargne"
        items={[
          { label: 'Épargne collectée', value: total.toLocaleString('fr-FR'), unit: 'FCFA' },
          { label: 'Comptes actifs', value: String(activeAccounts.length) },
          { label: 'Montants bloqués', value: blockedTotal.toLocaleString('fr-FR'), unit: 'FCFA' },
          {
            label: 'Disponible',
            value: (total - blockedTotal).toLocaleString('fr-FR'),
            unit: 'FCFA',
          },
        ]}
      />

      <Card
        title="Comptes"
        subtitle={`${visible.length} compte(s)`}
        actions={
          <label className="text-muted flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showClosed}
              onChange={e => setShowClosed(e.target.checked)}
            />
            Afficher les comptes clôturés
          </label>
        }
      >
        <DataTable
          columns={columns}
          data={visible}
          rowKey={r => r.id}
          loading={loading}
          emptyMessage="Aucun compte d’épargne pour l’instant."
          emptyAction={
            canCreate && !isDemo ? (
              <Button onClick={() => setOpenForm(true)}>Ouvrir le premier compte</Button>
            ) : undefined
          }
        />
      </Card>

      <Card
        title="Calendrier des mouvements"
        subtitle="Dépôts, retraits, intérêts crédités et transferts, jour par jour"
        padded
      >
        <SavingsCalendar live={!isDemo} />
      </Card>

      {statementAccount && !isDemo ? (
        <Statement account={statementAccount} version={version} />
      ) : null}

      <OpenAccountModal
        open={openForm}
        clients={clients}
        products={products}
        registers={registers}
        onClose={() => setOpenForm(false)}
        onDone={done}
      />
      <AccountActionModal
        key={action ? `${action.kind}-${action.id}` : 'none'}
        kind={action?.kind ?? null}
        account={actionAccount}
        accounts={accounts}
        registers={registers}
        onClose={() => setAction(null)}
        onDone={done}
      />
    </div>
  );
}
