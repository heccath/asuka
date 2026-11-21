'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  closePeriodApi,
  closeYearApi,
  fetchPeriods,
  reopenPeriodApi,
  type ApiPeriod,
} from '../../lib/accounting';
import { Badge, Button, Card, Input, Modal, Select } from '../ui';

import { Alert, errMsg, MONTHS, STATUS_LABEL } from './common';

export interface ClosingTabProps {
  canModify: boolean;
  onChanged: () => void;
}

export function ClosingTab({ canModify, onChanged }: ClosingTabProps) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [periods, setPeriods] = useState<ApiPeriod[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reopening, setReopening] = useState<ApiPeriod | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      setPeriods(await fetchPeriods());
      setError(null);
    } catch (err) {
      setError(errMsg(err, 'Périodes indisponibles.'));
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      setNote(await fn());
      await load();
      onChanged();
    } catch (err) {
      setError(errMsg(err, 'Action refusée.'));
    } finally {
      setBusy(false);
    }
  };

  const monthStatus = (m: number): ApiPeriod | undefined =>
    periods.find(p => p.year === year && p.month === m);
  const annual = periods.find(p => p.year === year && p.month === null);
  const years = Array.from({ length: 5 }, (_, i) => thisYear - 3 + i);

  return (
    <div className="space-y-6">
      {error ? <Alert kind="error">{error}</Alert> : null}
      {note ? <Alert kind="success">{note}</Alert> : null}
      <Card
        title="Clôtures mensuelles"
        subtitle="Un mois se clôture après validation des provisions et clôture du mois précédent."
      >
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Select
            label="Exercice"
            value={String(year)}
            onChange={e => setYear(Number(e.target.value))}
            options={years.map(y => ({ value: String(y), label: String(y) }))}
          />
          {annual ? (
            <Badge tone="success">Exercice {STATUS_LABEL[annual.status] ?? annual.status}</Badge>
          ) : null}
        </div>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MONTHS.map((label, i) => {
            const m = i + 1;
            const p = monthStatus(m);
            const status = p?.status ?? 'ouverte';
            return (
              <li
                key={m}
                className="border-hairline flex items-center justify-between gap-2 rounded-xl border p-3"
              >
                <div>
                  <p className="text-ink text-sm font-medium capitalize">{label}</p>
                  <p className="text-muted text-xs">
                    {STATUS_LABEL[status]}
                    {p?.reopenReason ? ` — ${p.reopenReason}` : ''}
                  </p>
                </div>
                {canModify ? (
                  status === 'cloturee' && p ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setReopening(p);
                        setReason('');
                      }}
                    >
                      Rouvrir
                    </Button>
                  ) : status === 'ouverte' || status === 'rouverte' ? (
                    <Button
                      size="sm"
                      isLoading={busy}
                      onClick={() =>
                        void run(async () => {
                          await closePeriodApi(year, m);
                          return `${label} ${year} clôturé.`;
                        })
                      }
                    >
                      Clôturer
                    </Button>
                  ) : null
                ) : null}
              </li>
            );
          })}
        </ul>
      </Card>

      {canModify ? (
        <Card
          title="Clôture annuelle"
          subtitle="Exige les 12 mois clôturés ; poste les à-nouveaux et verrouille l’exercice (irréversible)."
        >
          <Button
            variant="danger-soft"
            disabled={annual?.status === 'verrouillee'}
            isLoading={busy}
            onClick={() =>
              void run(async () => {
                await closeYearApi(year);
                return `Exercice ${year} clôturé : à-nouveaux postés, période verrouillée.`;
              })
            }
          >
            Clôturer l’exercice {year}
          </Button>
        </Card>
      ) : null}

      <Modal
        open={reopening !== null}
        onClose={() => setReopening(null)}
        title="Rouvrir la période"
        description="Réouverture contrôlée : le motif est tracé et la re-clôture sera obligatoire."
        footer={
          <>
            <Button variant="secondary" onClick={() => setReopening(null)}>
              Annuler
            </Button>
            <Button
              isLoading={busy}
              onClick={() =>
                void run(async () => {
                  if (!reopening || reason.trim().length < 3)
                    throw new Error('Motif obligatoire (3 caractères minimum).');
                  await reopenPeriodApi(reopening.id, reason.trim());
                  setReopening(null);
                  return 'Période rouverte.';
                })
              }
            >
              Rouvrir
            </Button>
          </>
        }
      >
        <Input label="Motif" value={reason} onChange={e => setReason(e.target.value)} />
      </Modal>
    </div>
  );
}
