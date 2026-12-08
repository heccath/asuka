'use client';

// Radiations : proposition, double validation (OTP), rejet, recouvrement après radiation.
import { useCallback, useEffect, useState } from 'react';

import {
  fetchWriteOffs,
  proposeWriteOffApi,
  recoverWriteOffApi,
  rejectWriteOffApi,
  type WriteOffRow,
} from '../../lib/litigation';
import { Badge, Button, Card, DataTable, Input, Modal, SearchableSelect, type Column } from '../ui';

import { ErrorNote, errorMessage, formatDate, formatFcfa } from './shared';
import { WriteOffApproveModal } from './WriteOffApproveModal';

export interface ContractOption {
  id: string;
  label: string;
}

const STATUS: Record<
  WriteOffRow['status'],
  { label: string; tone: 'warning' | 'success' | 'neutral' }
> = {
  proposee: { label: 'Proposée', tone: 'warning' },
  validee: { label: 'Validée', tone: 'success' },
  rejetee: { label: 'Rejetée', tone: 'neutral' },
};

type Dialog =
  | { kind: 'propose' }
  | { kind: 'reject'; row: WriteOffRow }
  | { kind: 'recover'; row: WriteOffRow }
  | null;

export function WriteOffPanel({
  contracts,
  canExecute,
}: {
  contracts: ContractOption[];
  canExecute: boolean;
}) {
  const [rows, setRows] = useState<WriteOffRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState<WriteOffRow | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [contractId, setContractId] = useState('');
  const [amount, setAmount] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await fetchWriteOffs());
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Impossible de charger les radiations.'));
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        setRows(await fetchWriteOffs());
      } catch (err) {
        setError(errorMessage(err, 'Impossible de charger les radiations.'));
      }
    })();
  }, []);

  function open(d: Dialog): void {
    setDialog(d);
    setContractId('');
    setAmount('');
    setText('');
    setError(null);
  }

  async function submit(): Promise<void> {
    if (!dialog) return;
    setBusy(true);
    setError(null);
    try {
      if (dialog.kind === 'propose') {
        await proposeWriteOffApi({ contractId, amount: Number(amount), reason: text });
      } else if (dialog.kind === 'reject') {
        await rejectWriteOffApi(dialog.row.id, text);
      } else {
        await recoverWriteOffApi(dialog.row.id, Number(amount));
      }
      setDialog(null);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Action impossible.'));
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<WriteOffRow>[] = [
    { key: 'contractNo', header: 'Contrat', render: r => r.contractNo },
    { key: 'amount', header: 'Montant', align: 'right', render: r => formatFcfa(r.amount) },
    {
      key: 'status',
      header: 'Statut',
      render: r => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>,
    },
    { key: 'reason', header: 'Motif', render: r => r.reason ?? '—' },
    {
      key: 'recovered',
      header: 'Récupéré après radiation',
      align: 'right',
      render: r => formatFcfa(r.postWriteoffRecovered),
    },
    { key: 'since', header: 'Hors bilan depuis', render: r => formatDate(r.offBalanceSince) },
    {
      key: 'actions',
      header: 'Actions',
      render: r =>
        canExecute ? (
          <div className="flex flex-wrap gap-2">
            {r.status === 'proposee' ? (
              <>
                <Button size="sm" variant="danger-soft" onClick={() => setApproving(r)}>
                  Valider
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => open({ kind: 'reject', row: r })}
                >
                  Rejeter
                </Button>
              </>
            ) : null}
            {r.status === 'validee' ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => open({ kind: 'recover', row: r })}
              >
                Enregistrer un recouvrement
              </Button>
            ) : null}
          </div>
        ) : null,
    },
  ];

  const title =
    dialog?.kind === 'propose'
      ? 'Proposer une radiation'
      : dialog?.kind === 'reject'
        ? 'Rejeter la proposition'
        : 'Recouvrement après radiation';

  return (
    <Card
      title="Radiations"
      subtitle="Sortie du bilan après double validation (deux approbateurs distincts et code OTP)."
      actions={
        canExecute ? (
          <Button size="sm" onClick={() => open({ kind: 'propose' })}>
            Proposer une radiation
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        <ErrorNote message={dialog ? null : error} />
        <DataTable
          columns={columns}
          data={rows}
          rowKey={r => r.id}
          emptyMessage="Aucune radiation."
        />
      </div>

      <WriteOffApproveModal
        writeOff={approving}
        onClose={() => setApproving(null)}
        onDone={() => {
          setApproving(null);
          void load();
        }}
      />

      <Modal
        open={dialog !== null}
        onClose={() => setDialog(null)}
        title={title}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)}>
              Annuler
            </Button>
            <Button onClick={() => void submit()} isLoading={busy}>
              Confirmer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <ErrorNote message={error} />
          {dialog?.kind === 'propose' ? (
            <SearchableSelect
              label="Contrat"
              placeholder="Choisir un contrat"
              options={contracts.map(c => ({ value: c.id, label: c.label }))}
              value={contractId}
              onChange={e => setContractId(e.target.value)}
            />
          ) : null}
          {dialog?.kind === 'propose' || dialog?.kind === 'recover' ? (
            <Input
              label="Montant"
              suffix="FCFA"
              inputMode="decimal"
              value={amount}
              onChange={e => setAmount(e.target.value)}
            />
          ) : null}
          {dialog?.kind === 'propose' || dialog?.kind === 'reject' ? (
            <Input
              label={dialog.kind === 'propose' ? 'Motif (3 caractères minimum)' : 'Motif du rejet'}
              value={text}
              onChange={e => setText(e.target.value)}
            />
          ) : null}
        </div>
      </Modal>
    </Card>
  );
}
