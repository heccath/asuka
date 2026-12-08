'use client';

// Fin de cycle : clôture d'un contrat soldé, clôture de la relation client,
// historique d'un client. Les contrats et clients proposés viennent de la file des impayés.
import { useState } from 'react';

import {
  closeClientRelationApi,
  closeContractApi,
  fetchClientHistory,
  type ClientHistory,
} from '../../lib/litigation';
import { Button, Card, SearchableSelect } from '../ui';

import { ErrorNote, InfoNote, errorMessage, formatDate, formatFcfa } from './shared';
import type { ContractOption } from './WriteOffPanel';

export interface ClientOption {
  id: string;
  label: string;
}

export function CyclePanel({
  contracts,
  clients,
  canExecute,
}: {
  contracts: ContractOption[];
  clients: ClientOption[];
  canExecute: boolean;
}) {
  const [contractId, setContractId] = useState('');
  const [clientId, setClientId] = useState('');
  const [history, setHistory] = useState<ClientHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err, 'Action impossible.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Clôture" subtitle="Le solde doit être nul ; les garanties sont alors libérées.">
        <div className="space-y-4">
          <ErrorNote message={error} />
          <InfoNote message={info} />
          <SearchableSelect
            label="Contrat"
            placeholder="Choisir un contrat"
            options={contracts.map(c => ({ value: c.id, label: c.label }))}
            value={contractId}
            onChange={e => setContractId(e.target.value)}
          />
          {canExecute ? (
            <Button
              variant="secondary"
              disabled={!contractId || busy}
              onClick={() =>
                void run(async () => {
                  await closeContractApi(contractId);
                  setInfo('Contrat clôturé, garanties libérées.');
                })
              }
            >
              Clôturer le contrat
            </Button>
          ) : null}
          <SearchableSelect
            label="Client"
            placeholder="Choisir un client"
            options={clients.map(c => ({ value: c.id, label: c.label }))}
            value={clientId}
            onChange={e => {
              setClientId(e.target.value);
              setHistory(null);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={!clientId || busy}
              onClick={() => void run(async () => setHistory(await fetchClientHistory(clientId)))}
            >
              Voir l’historique
            </Button>
            {canExecute ? (
              <Button
                variant="danger-soft"
                disabled={!clientId || busy}
                onClick={() =>
                  void run(async () => {
                    await closeClientRelationApi(clientId);
                    setInfo('Relation clôturée ; purge KYC programmée à 5 ans.');
                  })
                }
              >
                Clôturer la relation
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      <Card title="Historique client">
        {history ? (
          <div className="space-y-4 text-sm">
            <p className="text-ink font-medium">
              {[history.client.firstName, history.client.lastName].filter(Boolean).join(' ')} ·{' '}
              {history.client.status}
            </p>
            <section aria-label="Contrats">
              <h3 className="text-ink mb-1 font-medium">Contrats</h3>
              <ul className="space-y-1">
                {history.contracts.map(c => (
                  <li key={c.id}>
                    {c.contractNo} · {c.status} · {formatFcfa(c.amount)}
                  </li>
                ))}
              </ul>
            </section>
            <section aria-label="Relances">
              <h3 className="text-ink mb-1 font-medium">Relances</h3>
              <ul className="space-y-1">
                {history.collections.map(c => (
                  <li key={c.id}>
                    {c.actionType} · {formatDate(c.executedAt)}
                    {c.result ? ` · ${c.result}` : ''}
                  </li>
                ))}
                {history.collections.length === 0 ? (
                  <li className="text-muted">Aucune relance.</li>
                ) : null}
              </ul>
            </section>
            <section aria-label="Radiations">
              <h3 className="text-ink mb-1 font-medium">Radiations</h3>
              <ul className="space-y-1">
                {history.writeOffs.map(w => (
                  <li key={w.id}>
                    {formatFcfa(w.amount)} · {w.status}
                  </li>
                ))}
                {history.writeOffs.length === 0 ? (
                  <li className="text-muted">Aucune radiation.</li>
                ) : null}
              </ul>
            </section>
          </div>
        ) : (
          <p className="text-muted text-sm">Choisissez un client puis « Voir l’historique ».</p>
        )}
      </Card>
    </div>
  );
}
