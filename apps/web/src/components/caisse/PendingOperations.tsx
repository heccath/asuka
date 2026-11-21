'use client';

import { useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  formatFcfa,
  requestCashOtpApi,
  validateCashOperationApi,
  type ApiCashOperation,
} from '../../lib/cash';
import { Badge, Button, Card, DataTable, Input, Modal, type Column } from '../ui';

import { Alert } from './Alert';

export interface PendingOperationsProps {
  operations: ApiCashOperation[];
  canValidate: boolean;
  onChanged: () => void;
}

/** Opérations au-delà du plafond : validation par une 2ᵉ personne avec OTP. */
export function PendingOperations({ operations, canValidate, onChanged }: PendingOperationsProps) {
  const pending = operations.filter(o => o.status === 'en_attente_double_validation');
  const [target, setTarget] = useState<ApiCashOperation | null>(null);
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const columns: Column<ApiCashOperation>[] = [
    { key: 'type', header: 'Type', render: r => r.type },
    { key: 'category', header: 'Catégorie', render: r => r.category },
    {
      key: 'amount',
      header: 'Montant',
      align: 'right',
      render: r => formatFcfa(Number(r.amount)),
    },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: () => <Badge tone="warning">En attente</Badge>,
    },
    {
      key: 'actions',
      header: 'Action',
      render: r =>
        canValidate ? (
          <Button
            size="sm"
            onClick={() => {
              setTarget(r);
              setOtp('');
              setSent(false);
              setError(null);
            }}
          >
            Valider
          </Button>
        ) : null,
    },
  ];

  const send = async () => {
    try {
      await requestCashOtpApi('operation_caisse');
      setSent(true);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Envoi du code impossible.');
    }
  };

  const validate = async () => {
    if (!target) return;
    if (!otp) {
      setError('Code OTP requis.');
      return;
    }
    setBusy(true);
    try {
      await validateCashOperationApi(target.id, otp);
      setNote('Opération validée — reçu numéroté généré et écriture comptabilisée.');
      setTarget(null);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Validation refusée.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Opérations à valider"
      subtitle="Au-delà du plafond d’opération : une 2ᵉ personne, distincte de l’auteur, valide avec OTP."
    >
      {note ? <Alert kind="success">{note}</Alert> : null}
      <DataTable
        columns={columns}
        data={pending}
        rowKey={r => r.id}
        emptyMessage="Aucune opération en attente de validation."
      />
      <Modal
        open={target !== null}
        onClose={() => setTarget(null)}
        title="Valider l’opération"
        footer={
          <>
            <Button variant="secondary" onClick={() => setTarget(null)}>
              Annuler
            </Button>
            <Button isLoading={busy} onClick={() => void validate()}>
              Valider
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {error ? <Alert kind="error">{error}</Alert> : null}
          {target ? (
            <p className="text-sm">
              {target.type} de{' '}
              <strong className="tabular">{formatFcfa(Number(target.amount))}</strong>
            </p>
          ) : null}
          <div className="flex items-end gap-2">
            <Input
              label="Code OTP"
              inputMode="numeric"
              value={otp}
              onChange={e => setOtp(e.target.value)}
              hint={sent ? 'Code envoyé sur votre téléphone.' : undefined}
            />
            <Button variant="secondary" onClick={() => void send()}>
              Envoyer le code
            </Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}
