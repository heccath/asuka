'use client';

// Enregistrement d'une relance (SMS, appel, lettre, visite…) avec son résultat,
// et historique des relances de l'impayé.
import { useEffect, useState } from 'react';

import {
  ACTION_LABELS,
  fetchArrearActions,
  recordCollectionActionApi,
  type ApiArrear,
  type ApiCollectionAction,
  type CollectionActionType,
} from '../../lib/collections';
import { Button, Modal, Select, Input } from '../ui';

import { ErrorNote, errorMessage, formatDate, formatFcfa } from './shared';

export interface RelanceModalProps {
  arrear: ApiArrear | null;
  canExecute: boolean;
  onClose: () => void;
  onDone: () => void;
}

const OPTIONS = (Object.keys(ACTION_LABELS) as CollectionActionType[]).map(k => ({
  value: k,
  label: ACTION_LABELS[k],
}));

export function RelanceModal(props: RelanceModalProps) {
  // `key` : état neuf pour chaque impayé ouvert.
  return <RelanceForm key={props.arrear?.arrearId ?? 'none'} {...props} />;
}

function RelanceForm({ arrear, canExecute, onClose, onDone }: RelanceModalProps) {
  const [actionType, setActionType] = useState<CollectionActionType>(
    arrear?.nextAction && arrear.nextAction in ACTION_LABELS
      ? (arrear.nextAction as CollectionActionType)
      : 'sms'
  );
  const [result, setResult] = useState('');
  const [history, setHistory] = useState<ApiCollectionAction[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const arrearId = arrear?.arrearId ?? null;

  useEffect(() => {
    if (!arrearId) return;
    void fetchArrearActions(arrearId)
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [arrearId]);

  async function submit(): Promise<void> {
    if (!arrear) return;
    setBusy(true);
    setError(null);
    try {
      await recordCollectionActionApi({
        arrearId: arrear.arrearId,
        actionType,
        result: result.trim() || undefined,
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err, "Impossible d'enregistrer la relance."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={arrear !== null}
      onClose={onClose}
      title="Relance"
      description={
        arrear
          ? `${arrear.clientName ?? 'Client'} · contrat ${arrear.contractNo ?? '—'} · J+${arrear.daysOverdue} · ${formatFcfa(arrear.amountDue)}`
          : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
          {canExecute ? (
            <Button onClick={() => void submit()} isLoading={busy}>
              Enregistrer la relance
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        <ErrorNote message={error} />
        {canExecute ? (
          <>
            <Select
              label="Type de relance"
              options={OPTIONS}
              value={actionType}
              onChange={e => setActionType(e.target.value as CollectionActionType)}
            />
            <Input
              label="Résultat"
              hint="Ex. promesse de paiement vendredi, injoignable, refus."
              value={result}
              onChange={e => setResult(e.target.value)}
            />
          </>
        ) : (
          <p className="text-muted text-sm">Vous pouvez consulter l’historique, pas relancer.</p>
        )}
        <div>
          <h3 className="text-ink mb-2 text-sm font-medium">Historique des relances</h3>
          {history.length === 0 ? (
            <p className="text-muted text-sm">Aucune relance enregistrée.</p>
          ) : (
            <ul className="divide-hairline border-hairline divide-y rounded-xl border">
              {history.map(h => (
                <li key={h.id} className="px-3 py-2 text-sm">
                  <span className="text-ink font-medium">{ACTION_LABELS[h.actionType]}</span>
                  <span className="text-muted"> · {formatDate(h.executedAt)}</span>
                  {h.result ? <p className="text-muted">{h.result}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
