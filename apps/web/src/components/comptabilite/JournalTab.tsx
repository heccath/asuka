'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  entryTotals,
  fetchEntry,
  fetchJournal,
  reverseEntryApi,
  validateEntryApi,
  type ApiJournalEntry,
} from '../../lib/accounting';
import { Badge, Button, Card, DataTable, Input, Modal, Select, type Column } from '../ui';

import { Alert, errMsg, fmt, shortDate, STATUS_LABEL, STICKY_FIRST } from './common';
import { ManualEntryModal } from './ManualEntryModal';

export interface JournalTabProps {
  canCreate: boolean;
  canModify: boolean;
  onChanged: () => void;
}

export function JournalTab({ canCreate, canModify, onChanged }: JournalTabProps) {
  const [entries, setEntries] = useState<ApiJournalEntry[]>([]);
  const [journal, setJournal] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [detail, setDetail] = useState<ApiJournalEntry | null>(null);
  const [reversing, setReversing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetchJournal({
        journal: journal || undefined,
        from: from || undefined,
        to: to || undefined,
      });
      setEntries(res.entries);
      setError(null);
    } catch (err) {
      setError(errMsg(err, 'Journal indisponible.'));
    }
  }, [journal, from, to]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const open = async (id: string) => {
    try {
      setDetail(await fetchEntry(id));
      setReversing(false);
      setReason('');
    } catch (err) {
      setError(errMsg(err, 'Pièce indisponible.'));
    }
  };

  const validate = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      await validateEntryApi(detail.id);
      setNote(`Pièce ${detail.entryNo} validée.`);
      setDetail(null);
      await load();
      onChanged();
    } catch (err) {
      setError(errMsg(err, 'Validation refusée.'));
      setDetail(null);
    } finally {
      setBusy(false);
    }
  };

  const reverse = async () => {
    if (!detail) return;
    if (reason.trim().length < 3) {
      setError('Le motif de contre-passation est obligatoire (3 caractères minimum).');
      return;
    }
    setBusy(true);
    try {
      const rev = await reverseEntryApi(detail.id, reason.trim());
      setNote(`Pièce ${detail.entryNo} contre-passée par ${rev.entryNo}.`);
      setDetail(null);
      await load();
      onChanged();
    } catch (err) {
      setError(errMsg(err, 'Contre-passation refusée.'));
      setDetail(null);
    } finally {
      setBusy(false);
    }
  };

  const shown = status ? entries.filter(e => e.status === status) : entries;

  const columns: Column<ApiJournalEntry>[] = [
    {
      key: 'entryNo',
      header: 'Pièce',
      className: STICKY_FIRST,
      render: r => (
        <button
          type="button"
          onClick={() => void open(r.id)}
          className="text-accent-hover font-mono text-sm underline underline-offset-2"
        >
          {r.entryNo}
        </button>
      ),
    },
    { key: 'entryDate', header: 'Date', render: r => shortDate(r.entryDate) },
    { key: 'journal', header: 'Journal', render: r => r.journal },
    { key: 'sourceType', header: 'Source', render: r => r.sourceType ?? '—' },
    { key: 'debit', header: 'Débit', align: 'right', render: r => fmt(entryTotals(r.lines).debit) },
    {
      key: 'credit',
      header: 'Crédit',
      align: 'right',
      render: r => fmt(entryTotals(r.lines).credit),
    },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: r => (
        <Badge
          tone={
            r.status === 'validee' ? 'success' : r.status === 'brouillon' ? 'warning' : 'neutral'
          }
        >
          {STATUS_LABEL[r.status] ?? r.status}
        </Badge>
      ),
    },
  ];

  const lineCols: Column<NonNullable<ApiJournalEntry['lines']>[number]>[] = [
    {
      key: 'accountCode',
      header: 'Compte',
      render: l => <span className="font-mono">{l.accountCode}</span>,
    },
    { key: 'accountLabel', header: 'Libellé', render: l => l.accountLabel },
    {
      key: 'debit',
      header: 'Débit',
      align: 'right',
      render: l => (Number(l.debit) ? fmt(Number(l.debit)) : '—'),
    },
    {
      key: 'credit',
      header: 'Crédit',
      align: 'right',
      render: l => (Number(l.credit) ? fmt(Number(l.credit)) : '—'),
    },
  ];

  return (
    <Card
      title="Journal des écritures"
      subtitle="Cliquez sur une pièce pour la consulter, la valider ou la contre-passer."
    >
      <div className="space-y-4">
        {error ? <Alert kind="error">{error}</Alert> : null}
        {note ? <Alert kind="success">{note}</Alert> : null}
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label="Journal"
            value={journal}
            onChange={e => setJournal(e.target.value)}
            options={[
              { value: '', label: 'Tous' },
              { value: 'caisse', label: 'Caisse' },
              { value: 'banque', label: 'Banque' },
              { value: 'operations_diverses', label: 'Opérations diverses' },
              { value: 'a_nouveaux', label: 'À-nouveaux' },
            ]}
          />
          <Select
            label="Statut"
            value={status}
            onChange={e => setStatus(e.target.value)}
            options={[
              { value: '', label: 'Tous' },
              { value: 'brouillon', label: 'Brouillon' },
              { value: 'validee', label: 'Validée' },
              { value: 'contre_passee', label: 'Contre-passée' },
            ]}
          />
          <Input label="Du" type="date" value={from} onChange={e => setFrom(e.target.value)} />
          <Input label="Au" type="date" value={to} onChange={e => setTo(e.target.value)} />
          {canCreate ? <Button onClick={() => setManualOpen(true)}>Nouvelle saisie</Button> : null}
        </div>
        <DataTable
          columns={columns}
          data={shown}
          rowKey={r => r.id}
          emptyMessage="Aucune écriture comptable."
        />
      </div>

      <ManualEntryModal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        onCreated={no => {
          setManualOpen(false);
          setNote(`Brouillon ${no} créé : validez-le pour le comptabiliser.`);
          void load();
          onChanged();
        }}
      />

      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        size="lg"
        title={detail ? `Pièce ${detail.entryNo}` : ''}
        description={
          detail
            ? `${shortDate(detail.entryDate)} · ${detail.journal} · ${STATUS_LABEL[detail.status] ?? detail.status}`
            : undefined
        }
        footer={
          detail && canModify ? (
            <>
              {detail.status === 'brouillon' ? (
                <Button isLoading={busy} onClick={() => void validate()}>
                  Valider la pièce
                </Button>
              ) : null}
              {detail.status === 'validee' && detail.sourceType !== 'contre_passation' ? (
                reversing ? (
                  <Button variant="danger" isLoading={busy} onClick={() => void reverse()}>
                    Confirmer la contre-passation
                  </Button>
                ) : (
                  <Button variant="danger-soft" onClick={() => setReversing(true)}>
                    Contre-passer
                  </Button>
                )
              ) : null}
            </>
          ) : undefined
        }
      >
        {detail ? (
          <div className="space-y-4">
            <DataTable
              columns={lineCols}
              data={detail.lines ?? []}
              rowKey={l => `${l.accountCode}-${l.debit}-${l.credit}`}
            />
            {reversing ? (
              <div className="space-y-2">
                <Alert kind="warning">
                  La contre-passation est irréversible : une pièce miroir est créée et la pièce
                  d’origine passe à « contre-passée ».
                </Alert>
                <Input
                  label="Motif (obligatoire)"
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </Card>
  );
}
