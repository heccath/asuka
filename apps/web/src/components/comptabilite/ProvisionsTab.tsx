'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  adjustProvisionApi,
  computeProvisionsApi,
  fetchProvisions,
  monthStart,
  validateProvisionsApi,
  type ApiProvision,
} from '../../lib/accounting';
import { Badge, Button, Card, DataTable, Input, Modal, type Column } from '../ui';

import { Alert, errMsg, fmt, STATUS_LABEL, STICKY_FIRST } from './common';

const CATEGORY_LABEL: Record<string, string> = {
  saine: 'Créances saines',
  sous_surveillance: 'Sous surveillance',
  douteuse: 'Douteuses',
  compromise: 'Compromises',
};

export interface ProvisionsTabProps {
  canModify: boolean;
  onChanged: () => void;
}

export function ProvisionsTab({ canModify, onChanged }: ProvisionsTabProps) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [rows, setRows] = useState<ApiProvision[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adjusting, setAdjusting] = useState<ApiProvision | null>(null);
  const [rate, setRate] = useState('');
  const [why, setWhy] = useState('');

  const period = (() => {
    const [y, m] = month.split('-').map(Number);
    return monthStart(y, m);
  })();

  const load = useCallback(async () => {
    try {
      setRows(await fetchProvisions(period));
      setError(null);
    } catch (err) {
      setError(errMsg(err, 'Provisions indisponibles.'));
    }
  }, [period]);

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

  const total = rows.reduce((s, r) => s + Number(r.provisionAmount), 0);
  const validated =
    rows.length > 0 && rows.every(r => r.status === 'validee' || r.status === 'ajustee');

  const columns: Column<ApiProvision>[] = [
    {
      key: 'category',
      header: 'Catégorie de risque',
      className: STICKY_FIRST,
      render: r => CATEGORY_LABEL[r.category] ?? r.category,
    },
    { key: 'baseAmount', header: 'Base', align: 'right', render: r => fmt(Number(r.baseAmount)) },
    {
      key: 'rate',
      header: 'Taux',
      align: 'right',
      render: r => `${(Number(r.rate) * 100).toLocaleString('fr-FR')} %`,
    },
    {
      key: 'provisionAmount',
      header: 'Provision',
      align: 'right',
      render: r => fmt(Number(r.provisionAmount)),
    },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: r => (
        <Badge
          tone={r.status === 'validee' ? 'success' : r.status === 'ajustee' ? 'neutral' : 'warning'}
        >
          {STATUS_LABEL[r.status] ?? r.status}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: r =>
        canModify ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setAdjusting(r);
              setRate(String(Number(r.rate) * 100));
              setWhy('');
            }}
          >
            Ajuster
          </Button>
        ) : (
          (r.justification ?? '—')
        ),
    },
  ];

  return (
    <div className="space-y-6">
      {error ? <Alert kind="error">{error}</Alert> : null}
      {note ? <Alert kind="success">{note}</Alert> : null}
      <Card
        title="Provisions pour créances douteuses"
        subtitle="Calcul mensuel par ancienneté d’impayé, validation (dotation ou reprise), ajustement justifié."
      >
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Input label="Mois" type="month" value={month} onChange={e => setMonth(e.target.value)} />
          {canModify ? (
            <>
              <Button
                variant="secondary"
                isLoading={busy}
                onClick={() =>
                  void run(async () => {
                    await computeProvisionsApi(period);
                    return 'Provisions calculées.';
                  })
                }
              >
                Calculer
              </Button>
              <Button
                isLoading={busy}
                disabled={rows.length === 0 || validated}
                onClick={() =>
                  void run(async () => {
                    await validateProvisionsApi(period);
                    return 'Provisions validées : dotation ou reprise comptabilisée.';
                  })
                }
              >
                Valider
              </Button>
            </>
          ) : null}
        </div>
        <DataTable
          columns={columns}
          data={rows}
          rowKey={r => r.id}
          emptyMessage="Aucune provision calculée pour ce mois."
        />
        {rows.length > 0 ? (
          <p className="tabular mt-3 text-right text-sm font-semibold">Total : {fmt(total)}</p>
        ) : null}
      </Card>

      <Modal
        open={adjusting !== null}
        onClose={() => setAdjusting(null)}
        title="Ajuster le taux de provision"
        description="Un ajustement exige une justification ; s’il porte sur une provision validée, l’écart est comptabilisé immédiatement."
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdjusting(null)}>
              Annuler
            </Button>
            <Button
              isLoading={busy}
              onClick={() =>
                void run(async () => {
                  const pct = Number(rate);
                  if (!adjusting || !Number.isFinite(pct) || pct < 0 || pct > 100)
                    throw new Error('Taux invalide (0 à 100 %).');
                  if (why.trim().length < 3)
                    throw new Error('Justification obligatoire (3 caractères minimum).');
                  await adjustProvisionApi(adjusting.id, pct / 100, why.trim());
                  setAdjusting(null);
                  return 'Provision ajustée.';
                })
              }
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="Nouveau taux (%)"
            type="number"
            min={0}
            max={100}
            value={rate}
            onChange={e => setRate(e.target.value)}
          />
          <Input label="Justification" value={why} onChange={e => setWhy(e.target.value)} />
        </div>
      </Modal>
    </div>
  );
}
