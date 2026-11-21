'use client';

import { useCallback, useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  buildClosureMinutes,
  countTotal,
  DENOMINATIONS,
  discrepancyLabel,
  fetchCashClosure,
  fetchCashClosures,
  formatFcfa,
  requestCashOtpApi,
  submitCashClosureApi,
  validateCashClosureApi,
  type ApiCashClosure,
  type ClosureResult,
} from '../../lib/cash';
import { Badge, Button, Card, DataTable, Input, Modal, type Column } from '../ui';

import { Alert } from './Alert';
import { CashCountForm } from './CashCountForm';

export interface ClosurePanelProps {
  registerId: string;
  registerOpen: boolean;
  canClose: boolean;
  onChanged: () => void;
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Clôture de journée : comptage → écart → procédure de contrôle → validation superviseur. */
export function ClosurePanel({ registerId, registerOpen, canClose, onChanged }: ClosurePanelProps) {
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [result, setResult] = useState<ClosureResult | null>(null);
  const [closures, setClosures] = useState<ApiCashClosure[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<ApiCashClosure | null>(null);
  const [otp, setOtp] = useState('');
  const [justification, setJustification] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(async () => {
    if (!registerId) return;
    try {
      setClosures(
        await fetchCashClosures({ registerId, from: from || undefined, to: to || undefined })
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Historique indisponible.');
    }
  }, [registerId, from, to]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const list = DENOMINATIONS.map(d => ({
        denomination: d,
        quantity: Number(counts[d] ?? 0),
      })).filter(c => c.quantity > 0);
      if (list.length === 0) {
        setError('Saisissez au moins une coupure comptée.');
        return;
      }
      const res = await submitCashClosureApi(registerId, list);
      setResult(res);
      setCounts({});
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Clôture refusée.');
    } finally {
      setBusy(false);
    }
  };

  const openValidate = (c: ApiCashClosure) => {
    setTarget(c);
    setOtp('');
    setJustification('');
    setOtpSent(false);
    setModalError(null);
  };

  const sendOtp = async () => {
    try {
      await requestCashOtpApi('cloture_caisse');
      setOtpSent(true);
      setModalError(null);
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : 'Envoi du code impossible.');
    }
  };

  const validate = async () => {
    if (!target) return;
    const hasGap = Math.abs(target.discrepancy) >= 0.005;
    if (hasGap && (!otp || justification.trim().length < 3)) {
      setModalError('Écart : le code OTP et une justification (3 caractères minimum) sont requis.');
      return;
    }
    setBusy(true);
    try {
      const res = await validateCashClosureApi(target.id, {
        otpCode: hasGap ? otp : undefined,
        justification: hasGap ? justification.trim() : undefined,
      });
      setNote(`Clôture validée — procès-verbal ${res.pvNo}. La caisse est fermée.`);
      setTarget(null);
      setResult(null);
      await load();
      onChanged();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : 'Validation refusée.');
    } finally {
      setBusy(false);
    }
  };

  const exportPv = async (c: ApiCashClosure) => {
    try {
      const full = await fetchCashClosure(c.id);
      download(
        `${c.pvNo ?? 'cloture'}-${c.closureDate}.txt`,
        buildClosureMinutes(full, full.counts)
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Export impossible.');
    }
  };

  const columns: Column<ApiCashClosure>[] = [
    { key: 'closureDate', header: 'Date', render: r => r.closureDate },
    { key: 'registerName', header: 'Caisse', render: r => r.registerName },
    {
      key: 'theoreticalBalance',
      header: 'Théorique',
      align: 'right',
      render: r => formatFcfa(r.theoreticalBalance),
    },
    {
      key: 'countedBalance',
      header: 'Compté',
      align: 'right',
      render: r => formatFcfa(r.countedBalance),
    },
    {
      key: 'discrepancy',
      header: 'Écart',
      align: 'right',
      render: r => (
        <span className={Math.abs(r.discrepancy) >= 0.005 ? 'text-danger font-medium' : ''}>
          {formatFcfa(r.discrepancy)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: r =>
        r.status === 'validee' ? (
          <Badge tone="success">{r.pvNo ?? 'Validée'}</Badge>
        ) : (
          <Badge tone="warning">À valider</Badge>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: r => (
        <span className="flex gap-2">
          {r.status !== 'validee' && canClose ? (
            <Button size="sm" onClick={() => openValidate(r)}>
              Valider
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => void exportPv(r)}>
            PV
          </Button>
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {error ? <Alert kind="error">{error}</Alert> : null}
      {note ? <Alert kind="success">{note}</Alert> : null}

      {canClose ? (
        <Card
          title="Clôture de journée"
          subtitle="Comptez les espèces par coupure, sans connaître le solde théorique."
        >
          {!registerOpen ? (
            <p className="text-muted text-sm">La caisse est fermée : aucune clôture à soumettre.</p>
          ) : (
            <div className="space-y-4">
              <CashCountForm counts={counts} onChange={setCounts} disabled={busy} />
              <p className="text-muted text-xs">
                Total saisi : {formatFcfa(countTotal(counts))}. Les opérations au-delà du plafond
                doivent être validées avant la clôture.
              </p>
              <Button isLoading={busy} onClick={() => void submit()}>
                Soumettre la clôture
              </Button>
            </div>
          )}
          {result ? (
            <div
              className="border-hairline mt-4 space-y-2 rounded-xl border p-4 text-sm"
              aria-live="polite"
            >
              <p className="flex justify-between">
                <span className="text-muted">Solde théorique</span>
                <span className="tabular">{formatFcfa(result.theoreticalBalance)}</span>
              </p>
              <p className="flex justify-between">
                <span className="text-muted">Solde compté</span>
                <span className="tabular">{formatFcfa(result.countedBalance)}</span>
              </p>
              <p className="flex justify-between font-semibold">
                <span>{discrepancyLabel(result.discrepancy)}</span>
                <span className="tabular">{formatFcfa(result.discrepancy)}</span>
              </p>
              {result.requiresSupervisor ? (
                <Alert kind="warning">
                  Procédure de contrôle ouverte : recomptez les coupures, puis un superviseur (autre
                  que le caissier) valide avec OTP et justification.
                </Alert>
              ) : (
                <Alert kind="success">Aucun écart : un superviseur peut valider la clôture.</Alert>
              )}
            </div>
          ) : null}
        </Card>
      ) : null}

      <Card title="Historique des clôtures">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <Input label="Du" type="date" value={from} onChange={e => setFrom(e.target.value)} />
          <Input label="Au" type="date" value={to} onChange={e => setTo(e.target.value)} />
        </div>
        <DataTable
          columns={columns}
          data={closures}
          rowKey={r => r.id}
          emptyMessage="Aucune clôture pour cette caisse."
        />
      </Card>

      <Modal
        open={target !== null}
        onClose={() => setTarget(null)}
        title="Valider la clôture"
        description="Séparation des tâches : le caissier ne peut pas valider sa propre clôture."
        footer={
          <>
            <Button variant="secondary" onClick={() => setTarget(null)}>
              Annuler
            </Button>
            <Button isLoading={busy} onClick={() => void validate()}>
              Valider et fermer la caisse
            </Button>
          </>
        }
      >
        {target ? (
          <div className="space-y-4">
            {modalError ? <Alert kind="error">{modalError}</Alert> : null}
            <p className="text-sm">
              {target.registerName} — {discrepancyLabel(target.discrepancy)} :{' '}
              <strong className="tabular">{formatFcfa(target.discrepancy)}</strong>
            </p>
            {Math.abs(target.discrepancy) >= 0.005 ? (
              <>
                <div className="flex items-end gap-2">
                  <Input
                    label="Code OTP"
                    inputMode="numeric"
                    value={otp}
                    onChange={e => setOtp(e.target.value)}
                    hint={otpSent ? 'Code envoyé sur votre téléphone.' : undefined}
                  />
                  <Button variant="secondary" onClick={() => void sendOtp()}>
                    Envoyer le code
                  </Button>
                </div>
                <Input
                  label="Justification de l’écart"
                  value={justification}
                  onChange={e => setJustification(e.target.value)}
                />
              </>
            ) : (
              <p className="text-muted text-sm">Aucun écart : pas d’OTP requis.</p>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
