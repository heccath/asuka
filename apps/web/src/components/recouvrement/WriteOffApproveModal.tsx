'use client';

// Seconde validation d'une radiation : un approbateur distinct reçoit un code OTP
// (SMS) et le communique ; la radiation n'est validée qu'avec ce code (US-O-31).
import { useEffect, useState } from 'react';

import {
  approveWriteOffApi,
  fetchWriteOffApprovers,
  sendWriteOffOtpApi,
  type WriteOffApprover,
  type WriteOffRow,
} from '../../lib/litigation';
import { Button, Input, Modal, SearchableSelect } from '../ui';

import { ErrorNote, InfoNote, errorMessage, formatFcfa } from './shared';

export interface WriteOffApproveModalProps {
  writeOff: WriteOffRow | null;
  onClose: () => void;
  onDone: () => void;
}

export function WriteOffApproveModal(props: WriteOffApproveModalProps) {
  // `key` : état neuf à chaque radiation ouverte (pas de remise à zéro dans un effet).
  return <ApproveForm key={props.writeOff?.id ?? 'none'} {...props} />;
}

function ApproveForm({ writeOff, onClose, onDone }: WriteOffApproveModalProps) {
  const [approvers, setApprovers] = useState<WriteOffApprover[]>([]);
  const [second, setSecond] = useState('');
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const id = writeOff?.id ?? null;
  useEffect(() => {
    if (!id) return;
    void fetchWriteOffApprovers()
      .then(setApprovers)
      .catch(err => setError(errorMessage(err, 'Impossible de charger les approbateurs.')));
  }, [id]);

  async function sendOtp(): Promise<void> {
    if (!writeOff || !second) return;
    setBusy(true);
    setError(null);
    try {
      await sendWriteOffOtpApi(writeOff.id, second);
      setSent(true);
    } catch (err) {
      setError(errorMessage(err, "Impossible d'envoyer le code."));
    } finally {
      setBusy(false);
    }
  }

  async function approve(): Promise<void> {
    if (!writeOff) return;
    setBusy(true);
    setError(null);
    try {
      await approveWriteOffApi(writeOff.id, { secondApprover: second, otpCode: otp.trim() });
      onDone();
    } catch (err) {
      setError(errorMessage(err, 'Validation refusée.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={writeOff !== null}
      onClose={onClose}
      title="Valider la radiation"
      description={
        writeOff
          ? `Contrat ${writeOff.contractNo} · ${formatFcfa(writeOff.amount)} · double validation`
          : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button
            variant="danger"
            onClick={() => void approve()}
            isLoading={busy}
            disabled={!second || otp.trim().length < 4}
          >
            Valider la radiation
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ErrorNote message={error} />
        <p className="text-muted text-sm">
          Vous êtes le premier approbateur. Choisissez un second approbateur : il reçoit un code par
          SMS et vous le communique.
        </p>
        <SearchableSelect
          label="Second approbateur"
          placeholder="Choisir une personne"
          options={approvers.map(a => ({ value: a.id, label: a.name }))}
          value={second}
          onChange={e => {
            setSecond(e.target.value);
            setSent(false);
          }}
        />
        <Button variant="secondary" onClick={() => void sendOtp()} disabled={!second || busy}>
          Envoyer le code
        </Button>
        {sent ? <InfoNote message="Code envoyé au second approbateur." /> : null}
        <Input
          label="Code reçu par le second approbateur"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={otp}
          onChange={e => setOtp(e.target.value)}
        />
      </div>
    </Modal>
  );
}
