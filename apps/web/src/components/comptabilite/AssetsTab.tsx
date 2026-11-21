'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  createAssetApi,
  depreciateApi,
  disposeAssetApi,
  fetchAssets,
  monthStart,
  type ApiAsset,
} from '../../lib/accounting';
import { Badge, Button, Card, DataTable, Input, Modal, Select, type Column } from '../ui';

import { Alert, errMsg, fmt, shortDate, STATUS_LABEL, STICKY_FIRST } from './common';

export interface AssetsTabProps {
  canCreate: boolean;
  canModify: boolean;
  onChanged: () => void;
}

export function AssetsTab({ canCreate, canModify, onChanged }: AssetsTabProps) {
  const [assets, setAssets] = useState<ApiAsset[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: '',
    value: '',
    date: '',
    mode: 'lineaire',
    years: '',
  });
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [disposing, setDisposing] = useState<ApiAsset | null>(null);
  const [disp, setDisp] = useState({
    date: new Date().toISOString().slice(0, 10),
    value: '',
    soldTo: '',
  });

  const load = useCallback(async () => {
    try {
      setAssets(await fetchAssets());
      setError(null);
    } catch (err) {
      setError(errMsg(err, 'Registre indisponible.'));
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

  const columns: Column<ApiAsset>[] = [
    { key: 'name', header: 'Immobilisation', className: STICKY_FIRST, render: r => r.name },
    { key: 'acquisitionDate', header: 'Acquisition', render: r => shortDate(r.acquisitionDate) },
    {
      key: 'acquisitionValue',
      header: 'Valeur brute',
      align: 'right',
      render: r => fmt(Number(r.acquisitionValue)),
    },
    {
      key: 'netBookValue',
      header: 'Valeur nette',
      align: 'right',
      render: r => fmt(Number(r.netBookValue)),
    },
    {
      key: 'usefulLife',
      header: 'Durée',
      render: r => `${r.usefulLife} mois · ${r.depreciationMode}`,
    },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: r => (
        <Badge tone={r.status === 'en_service' ? 'success' : 'neutral'}>
          {STATUS_LABEL[r.status] ?? r.status}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: r =>
        canModify && r.status === 'en_service' ? (
          <Button size="sm" variant="secondary" onClick={() => setDisposing(r)}>
            Céder
          </Button>
        ) : r.disposalValue ? (
          `Cédée ${fmt(Number(r.disposalValue))}`
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      {error ? <Alert kind="error">{error}</Alert> : null}
      {note ? <Alert kind="success">{note}</Alert> : null}

      {canModify ? (
        <Card
          title="Amortissement du mois"
          subtitle="Dotation de tous les actifs en service (idempotente par mois)."
        >
          <div className="flex flex-wrap items-end gap-3">
            <Input
              label="Mois"
              type="month"
              value={month}
              onChange={e => setMonth(e.target.value)}
            />
            <Button
              isLoading={busy}
              onClick={() =>
                void run(async () => {
                  const [y, m] = month.split('-').map(Number);
                  const res = await depreciateApi(monthStart(y, m));
                  return `Amortissement comptabilisé pour ${res.count} immobilisation(s).`;
                })
              }
            >
              Calculer et comptabiliser
            </Button>
          </div>
        </Card>
      ) : null}

      {canCreate ? (
        <Card title="Nouvelle immobilisation">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Input
              label="Désignation"
              value={form.name}
              onChange={e => setForm({ ...form, name: e.target.value })}
            />
            <Input
              label="Valeur d’acquisition"
              type="number"
              min={0}
              value={form.value}
              onChange={e => setForm({ ...form, value: e.target.value })}
            />
            <Input
              label="Date d’acquisition"
              type="date"
              value={form.date}
              onChange={e => setForm({ ...form, date: e.target.value })}
            />
            <Select
              label="Mode"
              value={form.mode}
              onChange={e => setForm({ ...form, mode: e.target.value })}
              options={[
                { value: 'lineaire', label: 'Linéaire' },
                { value: 'degressif', label: 'Dégressif' },
              ]}
            />
            <Input
              label="Durée (mois)"
              type="number"
              min={1}
              value={form.years}
              onChange={e => setForm({ ...form, years: e.target.value })}
            />
          </div>
          <Button
            className="mt-3"
            isLoading={busy}
            onClick={() =>
              void run(async () => {
                if (!form.name || !(Number(form.value) > 0) || !(Number(form.years) > 0)) {
                  throw new Error('Désignation, valeur positive et durée sont requises.');
                }
                await createAssetApi({
                  name: form.name,
                  acquisitionValue: Number(form.value),
                  acquisitionDate: form.date || undefined,
                  depreciationMode: form.mode === 'degressif' ? 'degressif' : 'lineaire',
                  usefulLifeMonths: Number(form.years),
                });
                setForm({ name: '', value: '', date: '', mode: 'lineaire', years: '' });
                return 'Immobilisation enregistrée.';
              })
            }
          >
            Enregistrer
          </Button>
        </Card>
      ) : null}

      <Card title="Registre des immobilisations">
        <DataTable
          columns={columns}
          data={assets}
          rowKey={r => r.id}
          emptyMessage="Aucune immobilisation."
        />
      </Card>

      <Modal
        open={disposing !== null}
        onClose={() => setDisposing(null)}
        title="Cession d’immobilisation"
        description={
          disposing
            ? `${disposing.name} — valeur nette ${fmt(Number(disposing.netBookValue))}`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDisposing(null)}>
              Annuler
            </Button>
            <Button
              isLoading={busy}
              onClick={() =>
                void run(async () => {
                  if (!disposing || disp.value === '')
                    throw new Error('Date et prix de cession sont requis.');
                  await disposeAssetApi(disposing.id, {
                    disposalDate: disp.date,
                    disposalValue: Number(disp.value),
                    soldTo: disp.soldTo || undefined,
                  });
                  setDisposing(null);
                  return 'Cession comptabilisée (résultat de cession inclus).';
                })
              }
            >
              Céder
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="Date de cession"
            type="date"
            value={disp.date}
            onChange={e => setDisp({ ...disp, date: e.target.value })}
          />
          <Input
            label="Prix de cession (FCFA)"
            type="number"
            min={0}
            value={disp.value}
            onChange={e => setDisp({ ...disp, value: e.target.value })}
          />
          <Input
            label="Acquéreur"
            value={disp.soldTo}
            onChange={e => setDisp({ ...disp, soldTo: e.target.value })}
          />
        </div>
      </Modal>
    </div>
  );
}
