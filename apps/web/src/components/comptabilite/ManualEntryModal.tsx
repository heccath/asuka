'use client';

import { useEffect, useState } from 'react';

import {
  checkManualEntry,
  createManualEntryApi,
  fetchChart,
  type ChartAccount,
  type ManualLine,
} from '../../lib/accounting';
import { Button, Input, Modal, Select } from '../ui';

import { Alert, errMsg, fmt } from './common';

interface DraftLine {
  accountCode: string;
  debit: string;
  credit: string;
}

const EMPTY: DraftLine = { accountCode: '', debit: '', credit: '' };

export interface ManualEntryModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (entryNo: string) => void;
}

/** Saisie manuelle : brouillon équilibré (débit = crédit) puis validation depuis le journal. */
export function ManualEntryModal({ open, onClose, onCreated }: ManualEntryModalProps) {
  const [chart, setChart] = useState<ChartAccount[]>([]);
  const [journal, setJournal] = useState('operations_diverses');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [lines, setLines] = useState<DraftLine[]>([{ ...EMPTY }, { ...EMPTY }]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || chart.length > 0) return;
    void fetchChart()
      .then(setChart)
      .catch(err => setError(errMsg(err, 'Plan comptable indisponible.')));
  }, [open, chart.length]);

  const parsed: ManualLine[] = lines.map(l => ({
    accountCode: l.accountCode,
    debit: l.debit ? Number(l.debit) : undefined,
    credit: l.credit ? Number(l.credit) : undefined,
  }));
  const check = checkManualEntry(parsed);

  const setLine = (i: number, patch: Partial<DraftLine>) =>
    setLines(prev => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  const submit = async () => {
    if (!check.ok) {
      setError(check.message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const entry = await createManualEntryApi({
        journal,
        entryDate: date,
        lines: parsed.filter(l => l.accountCode),
      });
      setLines([{ ...EMPTY }, { ...EMPTY }]);
      onCreated(entry.entryNo);
    } catch (err) {
      setError(errMsg(err, 'Saisie refusée.'));
    } finally {
      setBusy(false);
    }
  };

  const accountOptions = chart.map(a => ({ value: a.code, label: `${a.code} — ${a.label}` }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Saisie manuelle"
      description="L’écriture est créée en brouillon ; elle n’entre en comptabilité qu’une fois validée."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button isLoading={busy} disabled={!check.ok} onClick={() => void submit()}>
            Enregistrer le brouillon
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert kind="error">{error}</Alert> : null}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="Journal"
            value={journal}
            onChange={e => setJournal(e.target.value)}
            options={[
              { value: 'operations_diverses', label: 'Opérations diverses' },
              { value: 'caisse', label: 'Caisse' },
              { value: 'banque', label: 'Banque' },
            ]}
          />
          <Input
            label="Date de pièce"
            type="date"
            value={date}
            onChange={e => setDate(e.target.value)}
          />
        </div>
        <ul className="space-y-3">
          {lines.map((l, i) => (
            <li
              key={i}
              className="border-hairline grid grid-cols-1 gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_8rem_8rem_auto]"
            >
              <Select
                label={`Compte (ligne ${i + 1})`}
                value={l.accountCode}
                onChange={e => setLine(i, { accountCode: e.target.value })}
                options={accountOptions}
                placeholder="Choisir un compte"
              />
              <Input
                label="Débit"
                type="number"
                min={0}
                value={l.debit}
                onChange={e =>
                  setLine(i, { debit: e.target.value, credit: e.target.value ? '' : l.credit })
                }
              />
              <Input
                label="Crédit"
                type="number"
                min={0}
                value={l.credit}
                onChange={e =>
                  setLine(i, { credit: e.target.value, debit: e.target.value ? '' : l.debit })
                }
              />
              <Button
                variant="ghost"
                size="sm"
                className="self-end"
                disabled={lines.length <= 2}
                onClick={() => setLines(prev => prev.filter((_, idx) => idx !== i))}
                aria-label={`Supprimer la ligne ${i + 1}`}
              >
                Retirer
              </Button>
            </li>
          ))}
        </ul>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setLines(prev => [...prev, { ...EMPTY }])}
        >
          Ajouter une ligne
        </Button>
        <p
          className={`tabular rounded-xl px-3 py-2 text-sm ${check.ok ? 'bg-success-bg text-success' : 'bg-elevated text-muted'}`}
          aria-live="polite"
        >
          Débit {fmt(check.debit)} · Crédit {fmt(check.credit)}
          {check.ok ? ' — équilibrée' : check.message ? ` — ${check.message}` : ''}
        </p>
      </div>
    </Modal>
  );
}
