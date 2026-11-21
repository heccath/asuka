'use client';

import { useCallback, useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  fetchCashTransfers,
  formatFcfa,
  transferCashApi,
  type ApiCashRegister,
  type ApiCashTransfer,
} from '../../lib/cash';
import { Badge, Button, Card, DataTable, Input, Select, type Column } from '../ui';

import { Alert } from './Alert';

export interface TransfersPanelProps {
  registers: ApiCashRegister[];
  canTransfer: boolean;
  onChanged: () => void;
}

/** Transferts entre caisses (convoi) : saisie et suivi. */
export function TransfersPanel({ registers, canTransfer, onChanged }: TransfersPanelProps) {
  const [transfers, setTransfers] = useState<ApiCashTransfer[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [ref, setRef] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const name = (id: string) => registers.find(r => r.id === id)?.name ?? id.slice(0, 8);

  const load = useCallback(async () => {
    try {
      setTransfers(await fetchCashTransfers());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Transferts indisponibles.');
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const submit = async () => {
    setError(null);
    setNote(null);
    if (!from || !to) return setError('Choisissez la caisse source et la caisse destination.');
    if (from === to) return setError('Transfert impossible vers la même caisse.');
    if (!(Number(amount) > 0)) return setError('Montant invalide.');
    setBusy(true);
    try {
      await transferCashApi({
        fromRegister: from,
        toRegister: to,
        amount: Number(amount),
        transportRef: ref.trim() || undefined,
      });
      setNote('Transfert enregistré et comptabilisé.');
      setAmount('');
      setRef('');
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Transfert refusé.');
    } finally {
      setBusy(false);
    }
  };

  const options = registers.map(r => ({ value: r.id, label: r.name }));
  const columns: Column<ApiCashTransfer>[] = [
    {
      key: 'createdAt',
      header: 'Date',
      render: r => new Date(r.createdAt).toLocaleDateString('fr-FR'),
    },
    { key: 'fromRegister', header: 'De', render: r => name(r.fromRegister) },
    { key: 'toRegister', header: 'Vers', render: r => name(r.toRegister) },
    {
      key: 'amount',
      header: 'Montant',
      align: 'right',
      render: r => formatFcfa(Number(r.amount)),
    },
    { key: 'transportRef', header: 'Convoi', render: r => r.transportRef ?? '—' },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: r => <Badge tone="neutral">{r.status}</Badge>,
    },
  ];

  return (
    <div className="space-y-6">
      {canTransfer ? (
        <Card title="Transfert entre caisses">
          <div className="space-y-4">
            {error ? <Alert kind="error">{error}</Alert> : null}
            {note ? <Alert kind="success">{note}</Alert> : null}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Caisse source"
                value={from}
                onChange={e => setFrom(e.target.value)}
                options={options}
                placeholder="Choisir"
              />
              <Select
                label="Caisse destination"
                value={to}
                onChange={e => setTo(e.target.value)}
                options={options}
                placeholder="Choisir"
              />
              <Input
                label="Montant (FCFA)"
                type="number"
                min={0}
                value={amount}
                onChange={e => setAmount(e.target.value)}
              />
              <Input
                label="Référence du convoi"
                value={ref}
                onChange={e => setRef(e.target.value)}
              />
            </div>
            <Button isLoading={busy} onClick={() => void submit()}>
              Transférer
            </Button>
          </div>
        </Card>
      ) : error ? (
        <Alert kind="error">{error}</Alert>
      ) : null}
      <Card title="Transferts récents">
        <DataTable
          columns={columns}
          data={transfers}
          rowKey={r => r.id}
          emptyMessage="Aucun transfert."
        />
      </Card>
    </div>
  );
}
