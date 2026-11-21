// Relevé d'un compte : mouvements et historique (ouverture, blocages, clôture).
'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  fetchSavingsEvents,
  fetchSavingsTransactions,
  type ApiSavingsAccount,
  type ApiSavingsEvent,
  type ApiSavingsTransaction,
} from '../../lib/savings';
import { Card, DataTable, type Column } from '../ui';

import { fcfa } from './AccountActionModal';

const TXN_LABEL: Record<ApiSavingsTransaction['type'], string> = {
  depot: 'Dépôt',
  retrait: 'Retrait',
  interets_crediteurs: 'Intérêts',
  transfert: 'Transfert',
};
const EVENT_LABEL: Record<ApiSavingsEvent['type'], string> = {
  ouverture: 'Ouverture',
  blocage: 'Blocage',
  deblocage: 'Déblocage',
  cloture: 'Clôture',
};

const date = (iso: string): string => new Date(iso).toLocaleString('fr-FR');

export function Statement({ account, version }: { account: ApiSavingsAccount; version: number }) {
  const [txns, setTxns] = useState<ApiSavingsTransaction[]>([]);
  const [events, setEvents] = useState<ApiSavingsEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const [t, e] = await Promise.all([
          fetchSavingsTransactions(account.id),
          fetchSavingsEvents(account.id),
        ]);
        if (cancelled) return;
        setTxns(t);
        setEvents(e);
        setError(null);
      } catch (err) {
        if (!cancelled)
          setError(err instanceof ApiError ? err.message : 'Relevé indisponible pour le moment.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [account.id, version]);

  const txnColumns: Column<ApiSavingsTransaction>[] = [
    { key: 'createdAt', header: 'Date', render: r => date(r.createdAt) },
    { key: 'type', header: 'Opération', render: r => TXN_LABEL[r.type] },
    { key: 'channel', header: 'Canal', render: r => r.channel.replace('_', ' ') },
    {
      key: 'amount',
      header: 'Montant',
      align: 'right',
      render: r => (
        <span className={r.type === 'retrait' ? 'text-danger' : 'text-success'}>
          {r.type === 'retrait' ? '−' : '+'}
          {fcfa(Number(r.amount))}
        </span>
      ),
    },
  ];
  const eventColumns: Column<ApiSavingsEvent>[] = [
    { key: 'createdAt', header: 'Date', render: r => date(r.createdAt) },
    { key: 'type', header: 'Événement', render: r => EVENT_LABEL[r.type] },
    {
      key: 'amount',
      header: 'Montant',
      align: 'right',
      render: r => (Number(r.amount) > 0 ? fcfa(Number(r.amount)) : '—'),
    },
    { key: 'reason', header: 'Motif', render: r => r.reason ?? '—' },
  ];

  return (
    <div className="space-y-4">
      {error ? (
        <p role="alert" className="text-danger text-sm font-medium">
          {error}
        </p>
      ) : null}
      <Card title={`Relevé — ${account.clientName}`} subtitle={account.accountNo}>
        <DataTable
          columns={txnColumns}
          data={txns}
          rowKey={r => r.id}
          loading={loading}
          emptyMessage="Aucun mouvement sur ce compte pour l’instant."
        />
      </Card>
      <Card title="Historique du compte" subtitle="Ouverture, blocages, clôture">
        <DataTable
          columns={eventColumns}
          data={events}
          rowKey={r => r.id}
          loading={loading}
          emptyMessage="Aucun événement."
        />
      </Card>
    </div>
  );
}
