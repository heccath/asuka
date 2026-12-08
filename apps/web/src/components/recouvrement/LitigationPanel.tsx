'use client';

// Contentieux : liste des dossiers, ouverture (impayé ≥ J+30), dossier détaillé
// (chronologie, frais, garanties et leur réalisation).
import { useCallback, useEffect, useState } from 'react';

import {
  addLitigationCostApi,
  addLitigationEventApi,
  fetchLitigationCase,
  fetchLitigationCases,
  openLitigationCaseApi,
  realizeGuaranteeApi,
  type LitigationCaseDetail,
  type LitigationCaseRow,
} from '../../lib/litigation';
import { Badge, Button, Card, DataTable, Input, Modal, SearchableSelect, type Column } from '../ui';

import { ErrorNote, errorMessage, formatDate, formatFcfa } from './shared';
import type { ContractOption } from './WriteOffPanel';

const STATUS_LABEL: Record<string, string> = {
  ouvert: 'Ouvert',
  avec_huissier: 'Chez l’huissier',
  audience: 'Audience',
  clos: 'Clos',
};

export function LitigationPanel({
  contracts,
  canExecute,
}: {
  contracts: ContractOption[];
  canExecute: boolean;
}) {
  const [cases, setCases] = useState<LitigationCaseRow[]>([]);
  const [detail, setDetail] = useState<LitigationCaseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openDlg, setOpenDlg] = useState(false);
  const [contractId, setContractId] = useState('');
  const [openingCost, setOpeningCost] = useState('');
  const [eventType, setEventType] = useState('');
  const [eventDesc, setEventDesc] = useState('');
  const [costType, setCostType] = useState('');
  const [costAmount, setCostAmount] = useState('');
  const [realizeId, setRealizeId] = useState<string | null>(null);
  const [disposal, setDisposal] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setCases(await fetchLitigationCases());
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Impossible de charger les dossiers.'));
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function run(fn: () => Promise<unknown>, refreshId?: string): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
      if (refreshId) setDetail(await fetchLitigationCase(refreshId));
    } catch (err) {
      setError(errorMessage(err, 'Action impossible.'));
    } finally {
      setBusy(false);
    }
  }

  async function show(id: string): Promise<void> {
    try {
      setDetail(await fetchLitigationCase(id));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Dossier introuvable.'));
    }
  }

  const columns: Column<LitigationCaseRow>[] = [
    { key: 'contractNo', header: 'Contrat', render: r => r.contractNo },
    { key: 'openedAt', header: 'Ouvert le', render: r => formatDate(r.openedAt) },
    {
      key: 'status',
      header: 'Statut',
      render: r => <Badge tone="danger">{STATUS_LABEL[r.status] ?? r.status}</Badge>,
    },
    { key: 'costs', header: 'Frais', align: 'right', render: r => formatFcfa(r.totalCosts) },
    { key: 'recovered', header: 'Recouvré', align: 'right', render: r => formatFcfa(r.recovered) },
    {
      key: 'open',
      header: '',
      render: r => (
        <Button size="sm" variant="secondary" onClick={() => void show(r.id)}>
          Ouvrir le dossier
        </Button>
      ),
    },
  ];

  return (
    <Card
      title="Dossiers contentieux"
      subtitle="Un dossier s’ouvre à partir de J+30."
      actions={
        canExecute ? (
          <Button size="sm" onClick={() => setOpenDlg(true)}>
            Ouvrir un dossier
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        <ErrorNote message={openDlg || detail ? null : error} />
        <DataTable
          columns={columns}
          data={cases}
          rowKey={r => r.id}
          emptyMessage="Aucun dossier contentieux."
        />
      </div>

      <Modal
        open={openDlg}
        onClose={() => setOpenDlg(false)}
        title="Ouvrir un dossier contentieux"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpenDlg(false)}>
              Annuler
            </Button>
            <Button
              isLoading={busy}
              disabled={!contractId}
              onClick={() =>
                void run(async () => {
                  await openLitigationCaseApi(contractId, Number(openingCost) || 0);
                  setOpenDlg(false);
                })
              }
            >
              Ouvrir
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <ErrorNote message={error} />
          <SearchableSelect
            label="Contrat"
            placeholder="Choisir un contrat"
            options={contracts.map(c => ({ value: c.id, label: c.label }))}
            value={contractId}
            onChange={e => setContractId(e.target.value)}
          />
          <Input
            label="Frais d’ouverture"
            suffix="FCFA"
            inputMode="decimal"
            value={openingCost}
            onChange={e => setOpeningCost(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        size="lg"
        title={detail ? `Dossier ${detail.contract?.contractNo ?? ''}` : 'Dossier'}
        description={
          detail
            ? `Solde dû ${formatFcfa(detail.balance)} · frais ${formatFcfa(detail.totalCosts)} · recouvré ${formatFcfa(detail.recovered)}`
            : undefined
        }
      >
        {detail ? (
          <div className="space-y-6">
            <ErrorNote message={error} />
            <section aria-label="Chronologie">
              <h3 className="text-ink mb-2 text-sm font-medium">Chronologie</h3>
              {detail.events.length === 0 ? (
                <p className="text-muted text-sm">Aucun événement.</p>
              ) : (
                <ol className="border-hairline space-y-2 border-l pl-4">
                  {detail.events.map(ev => (
                    <li key={ev.id} className="text-sm">
                      <span className="text-ink font-medium">{ev.eventType}</span>
                      <span className="text-muted"> · {formatDate(ev.eventAt)}</span>
                      {ev.description ? <p className="text-muted">{ev.description}</p> : null}
                    </li>
                  ))}
                </ol>
              )}
              {canExecute ? (
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <Input
                    label="Événement"
                    placeholder="Huissier, audience, jugement…"
                    value={eventType}
                    onChange={e => setEventType(e.target.value)}
                  />
                  <Input
                    label="Précision"
                    value={eventDesc}
                    onChange={e => setEventDesc(e.target.value)}
                  />
                  <Button
                    size="sm"
                    disabled={!eventType.trim() || busy}
                    onClick={() =>
                      void run(async () => {
                        await addLitigationEventApi(detail.id, {
                          eventType: eventType.trim(),
                          description: eventDesc.trim() || undefined,
                        });
                        setEventType('');
                        setEventDesc('');
                      }, detail.id)
                    }
                  >
                    Ajouter
                  </Button>
                </div>
              ) : null}
            </section>

            <section aria-label="Frais">
              <h3 className="text-ink mb-2 text-sm font-medium">Frais</h3>
              <ul className="space-y-1 text-sm">
                {detail.costs.map(c => (
                  <li key={c.id} className="flex justify-between gap-3">
                    <span>
                      {c.costType} <span className="text-muted">({c.imputation})</span>
                    </span>
                    <span className="tabular">{formatFcfa(c.amount)}</span>
                  </li>
                ))}
                {detail.costs.length === 0 ? <li className="text-muted">Aucun frais.</li> : null}
              </ul>
              {canExecute ? (
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <Input
                    label="Nature du frais"
                    value={costType}
                    onChange={e => setCostType(e.target.value)}
                  />
                  <Input
                    label="Montant"
                    suffix="FCFA"
                    inputMode="decimal"
                    value={costAmount}
                    onChange={e => setCostAmount(e.target.value)}
                  />
                  <Button
                    size="sm"
                    disabled={
                      !costType.trim() || !(Number(costAmount) >= 0) || costAmount === '' || busy
                    }
                    onClick={() =>
                      void run(async () => {
                        await addLitigationCostApi(detail.id, {
                          costType: costType.trim(),
                          amount: Number(costAmount),
                          imputation: 'client',
                        });
                        setCostType('');
                        setCostAmount('');
                      }, detail.id)
                    }
                  >
                    Ajouter le frais
                  </Button>
                </div>
              ) : null}
            </section>

            <section aria-label="Garanties">
              <h3 className="text-ink mb-2 text-sm font-medium">Garanties</h3>
              {detail.guarantees.length === 0 ? (
                <p className="text-muted text-sm">Aucune garantie sur ce contrat.</p>
              ) : (
                <ul className="divide-hairline border-hairline divide-y rounded-xl border">
                  {detail.guarantees.map(g => (
                    <li
                      key={g.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                    >
                      <span>
                        <span className="text-ink font-medium">{g.type}</span>
                        {g.description ? ` · ${g.description}` : ''}
                        <span className="text-muted">
                          {' '}
                          · estimée {formatFcfa(g.valuation)} · {g.status}
                        </span>
                      </span>
                      {canExecute &&
                      ['constituee', 'en_mise_en_demeure', 'evaluee'].includes(g.status) ? (
                        <Button size="sm" variant="secondary" onClick={() => setRealizeId(g.id)}>
                          Réaliser
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {realizeId ? (
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <Input
                    label="Produit de la vente"
                    suffix="FCFA"
                    inputMode="decimal"
                    value={disposal}
                    onChange={e => setDisposal(e.target.value)}
                  />
                  <Button
                    size="sm"
                    disabled={disposal === '' || busy}
                    onClick={() =>
                      void run(async () => {
                        await realizeGuaranteeApi(realizeId, { disposalValue: Number(disposal) });
                        setRealizeId(null);
                        setDisposal('');
                      }, detail.id)
                    }
                  >
                    Confirmer la réalisation
                  </Button>
                </div>
              ) : null}
            </section>
          </div>
        ) : null}
      </Modal>
    </Card>
  );
}
