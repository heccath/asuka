'use client';

// Rééchelonnement : une seule fois par contrat, avec apport, puis approbation.
import { useCallback, useEffect, useState } from 'react';

import {
  approveReschedulingApi,
  fetchReschedulings,
  requestReschedulingApi,
  type ReschedulingRow,
} from '../../lib/litigation';
import { Badge, Button, Card, DataTable, Input, Modal, SearchableSelect, type Column } from '../ui';

import { ErrorNote, errorMessage, formatDate, formatFcfa } from './shared';
import type { ContractOption } from './WriteOffPanel';

const STATUS: Record<
  ReschedulingRow['status'],
  { label: string; tone: 'warning' | 'success' | 'neutral' }
> = {
  demandee: { label: 'Demandé', tone: 'warning' },
  approuvee: { label: 'Approuvé', tone: 'success' },
  refusee: { label: 'Refusé', tone: 'neutral' },
};

export function ReschedulingPanel({
  contracts,
  canExecute,
}: {
  contracts: ContractOption[];
  canExecute: boolean;
}) {
  const [rows, setRows] = useState<ReschedulingRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dlg, setDlg] = useState(false);
  const [contractId, setContractId] = useState('');
  const [down, setDown] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await fetchReschedulings());
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Impossible de charger les rééchelonnements.'));
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function run(fn: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Action impossible.'));
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<ReschedulingRow>[] = [
    { key: 'contractNo', header: 'Contrat', render: r => r.contractNo },
    { key: 'down', header: 'Apport', align: 'right', render: r => formatFcfa(r.downPayment) },
    { key: 'date', header: 'Demandé le', render: r => formatDate(r.createdAt) },
    {
      key: 'status',
      header: 'Statut',
      render: r => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>,
    },
    {
      key: 'actions',
      header: '',
      render: r =>
        canExecute && r.status === 'demandee' ? (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void run(() => approveReschedulingApi(r.id))}
          >
            Approuver
          </Button>
        ) : null,
    },
  ];

  return (
    <Card
      title="Rééchelonnements"
      subtitle="Un contrat ne peut être rééchelonné qu’une fois, avec un apport."
      actions={
        canExecute ? (
          <Button size="sm" onClick={() => setDlg(true)}>
            Demander un rééchelonnement
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        <ErrorNote message={dlg ? null : error} />
        <DataTable
          columns={columns}
          data={rows}
          rowKey={r => r.id}
          emptyMessage="Aucune demande de rééchelonnement."
        />
      </div>
      <Modal
        open={dlg}
        onClose={() => setDlg(false)}
        title="Demander un rééchelonnement"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDlg(false)}>
              Annuler
            </Button>
            <Button
              isLoading={busy}
              disabled={!contractId || !(Number(down) > 0)}
              onClick={() =>
                void run(async () => {
                  await requestReschedulingApi(contractId, Number(down));
                  setDlg(false);
                  setContractId('');
                  setDown('');
                })
              }
            >
              Envoyer la demande
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <ErrorNote message={error} />
          <SearchableSelect
            label="Contrat"
            placeholder="Choisir un contrat"
            options={contracts.map(c => ({ value: c.id, label: c.label }))}
            value={contractId}
            onChange={e => setContractId(e.target.value)}
          />
          <Input
            label="Apport"
            suffix="FCFA"
            inputMode="decimal"
            value={down}
            onChange={e => setDown(e.target.value)}
          />
        </div>
      </Modal>
    </Card>
  );
}
