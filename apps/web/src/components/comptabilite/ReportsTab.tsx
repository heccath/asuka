'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  fetchBalance,
  fetchFecCsv,
  fetchLedger,
  fetchStatements,
  type ApiBalance,
  type ApiBalanceRow,
  type ApiLedger,
  type ApiStatements,
} from '../../lib/accounting';
import { Button, Card, DataTable, Input, type Column } from '../ui';

import { Alert, downloadText, errMsg, fmt, shortDate, STICKY_FIRST } from './common';

export interface ReportsTabProps {
  canExport: boolean;
  refreshKey: number;
}

export function ReportsTab({ canExport, refreshKey }: ReportsTabProps) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [balance, setBalance] = useState<ApiBalance | null>(null);
  const [statements, setStatements] = useState<ApiStatements | null>(null);
  const [ledger, setLedger] = useState<ApiLedger | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const period = { from: from || undefined, to: to || undefined };
      const [b, s] = await Promise.all([fetchBalance(period), fetchStatements(period)]);
      setBalance(b);
      setStatements(s);
      setError(null);
    } catch (err) {
      setError(errMsg(err, 'États indisponibles.'));
    }
  }, [from, to]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load, refreshKey]);

  const openLedger = async (c: string) => {
    setCode(c);
    try {
      setLedger(await fetchLedger(c, { from: from || undefined, to: to || undefined }));
      setError(null);
    } catch (err) {
      setLedger(null);
      setError(errMsg(err, 'Grand livre indisponible.'));
    }
  };

  const exportFec = async () => {
    setBusy(true);
    try {
      const csv = await fetchFecCsv({ from: from || undefined, to: to || undefined });
      downloadText('fec.csv', csv);
    } catch (err) {
      setError(errMsg(err, 'Export FEC impossible.'));
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<ApiBalanceRow>[] = [
    {
      key: 'code',
      header: 'Compte',
      className: STICKY_FIRST,
      render: r => (
        <button
          type="button"
          onClick={() => void openLedger(r.code)}
          className="text-accent-hover font-mono text-sm underline underline-offset-2"
          title="Ouvrir le grand livre"
        >
          {r.code}
        </button>
      ),
    },
    { key: 'label', header: 'Libellé', render: r => r.label },
    { key: 'debit', header: 'Débit', align: 'right', render: r => fmt(r.debit) },
    { key: 'credit', header: 'Crédit', align: 'right', render: r => fmt(r.credit) },
    {
      key: 'soldeDebiteur',
      header: 'Solde débiteur',
      align: 'right',
      render: r => (r.soldeDebiteur > 0 ? fmt(r.soldeDebiteur) : '—'),
    },
    {
      key: 'soldeCrediteur',
      header: 'Solde créditeur',
      align: 'right',
      render: r => (r.soldeCrediteur > 0 ? fmt(r.soldeCrediteur) : '—'),
    },
  ];

  return (
    <div className="space-y-6">
      {error ? <Alert kind="error">{error}</Alert> : null}
      <div className="flex flex-wrap items-end gap-3">
        <Input label="Du" type="date" value={from} onChange={e => setFrom(e.target.value)} />
        <Input label="Au" type="date" value={to} onChange={e => setTo(e.target.value)} />
        {canExport ? (
          <Button variant="secondary" isLoading={busy} onClick={() => void exportFec()}>
            Exporter le FEC
          </Button>
        ) : null}
      </div>

      {statements ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Bilan (cumulé à la date de fin)">
            <dl className="tabular space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Actif</dt>
                <dd>{fmt(statements.bilan.actif)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Passif</dt>
                <dd>{fmt(statements.bilan.passif)}</dd>
              </div>
              <div className="border-hairline flex justify-between border-t pt-2 font-semibold">
                <dt>Écart</dt>
                <dd>{fmt(statements.bilan.ecart)}</dd>
              </div>
            </dl>
          </Card>
          <Card title="Compte de résultat (période)">
            <dl className="tabular space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Produits</dt>
                <dd>{fmt(statements.resultat.produits)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Charges</dt>
                <dd>{fmt(statements.resultat.charges)}</dd>
              </div>
              <div className="border-hairline flex justify-between border-t pt-2 font-semibold">
                <dt>Résultat</dt>
                <dd>{fmt(statements.resultat.resultat)}</dd>
              </div>
            </dl>
          </Card>
        </div>
      ) : null}

      <Card title="Balance générale" subtitle="Cliquez sur un compte pour ouvrir son grand livre.">
        {balance ? (
          balance.balanced ? (
            <Alert kind="success">Balance équilibrée.</Alert>
          ) : (
            <Alert kind="error">
              Balance déséquilibrée — écart :{' '}
              {fmt(Math.abs(balance.totalDebit - balance.totalCredit))}
            </Alert>
          )
        ) : null}
        <div className="mt-3">
          <DataTable
            columns={columns}
            data={balance?.accounts ?? []}
            rowKey={r => r.code}
            emptyMessage="Aucune écriture validée sur la période."
          />
        </div>
      </Card>

      {ledger ? (
        <Card
          title={`Grand livre — ${code} ${ledger.account.label}`}
          subtitle={`Solde : ${fmt(ledger.balance)} (débit ${fmt(ledger.totalDebit)}, crédit ${fmt(ledger.totalCredit)})`}
        >
          <DataTable
            columns={[
              {
                key: 'entryNo',
                header: 'Pièce',
                className: STICKY_FIRST,
                render: l => <span className="font-mono text-sm">{l.entryNo}</span>,
              },
              { key: 'entryDate', header: 'Date', render: l => shortDate(l.entryDate) },
              { key: 'debit', header: 'Débit', align: 'right', render: l => fmt(Number(l.debit)) },
              {
                key: 'credit',
                header: 'Crédit',
                align: 'right',
                render: l => fmt(Number(l.credit)),
              },
            ]}
            data={ledger.lines}
            rowKey={l => `${l.entryId}-${l.debit}-${l.credit}`}
            emptyMessage="Aucun mouvement."
          />
        </Card>
      ) : null}
    </div>
  );
}
