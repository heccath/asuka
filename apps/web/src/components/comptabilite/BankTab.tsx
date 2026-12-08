'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  createBankAccountApi,
  fetchBankAccounts,
  fetchBankStatements,
  fetchReconciliation,
  importBankStatementApi,
  justifyReconciliationApi,
  reconcileStatementApi,
  validateStatementApi,
  type ApiBankAccount,
  type ApiBankStatement,
  type ApiReconItem,
} from '../../lib/accounting';
import { Badge, Button, Card, DataTable, Input, Modal, SearchableSelect, type Column } from '../ui';

import { Alert, errMsg, fmt, shortDate, STATUS_LABEL, STICKY_FIRST } from './common';

export interface BankTabProps {
  canCreate: boolean;
  canModify: boolean;
}

export function BankTab({ canCreate, canModify }: BankTabProps) {
  const [accounts, setAccounts] = useState<ApiBankAccount[]>([]);
  const [statements, setStatements] = useState<ApiBankStatement[]>([]);
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Nouveau compte
  const [acc, setAcc] = useState({
    accountNo: '',
    bankName: '',
    label: '',
    chartAccountCode: '521000',
  });
  // Import
  const [imp, setImp] = useState({
    periodStart: '',
    periodEnd: '',
    opening: '',
    closing: '',
    csv: '',
  });
  // Rapprochement
  const [current, setCurrent] = useState<ApiBankStatement | null>(null);
  const [items, setItems] = useState<ApiReconItem[]>([]);
  const [justifying, setJustifying] = useState<ApiReconItem | null>(null);
  const [text, setText] = useState('');

  const load = useCallback(async () => {
    try {
      const a = await fetchBankAccounts();
      setAccounts(a);
      setAccountId(prev => prev || a[0]?.id || '');
      setStatements(await fetchBankStatements());
      setError(null);
    } catch (err) {
      setError(errMsg(err, 'Banque indisponible.'));
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const msg = await fn();
      if (msg) setNote(msg);
    } catch (err) {
      setError(errMsg(err, 'Action refusée.'));
    } finally {
      setBusy(false);
    }
  };

  const openRecon = async (s: ApiBankStatement) => {
    setCurrent(s);
    try {
      setItems(await fetchReconciliation(s.id));
    } catch (err) {
      setError(errMsg(err, 'Rapprochement indisponible.'));
    }
  };

  const onCsvFile = async (file: File | undefined) => {
    if (!file) return;
    setImp(p => ({ ...p, csv: '' }));
    const content = await file.text();
    setImp(p => ({ ...p, csv: content }));
  };

  const stmtCols: Column<ApiBankStatement>[] = [
    {
      key: 'period',
      header: 'Période',
      className: STICKY_FIRST,
      render: r => `${shortDate(r.periodStart)} → ${shortDate(r.periodEnd)}`,
    },
    {
      key: 'closing',
      header: 'Solde final',
      align: 'right',
      render: r => fmt(Number(r.closingBalance)),
    },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: r => (
        <Badge tone={r.status === 'valide' ? 'success' : 'warning'}>
          {STATUS_LABEL[r.status] ?? r.status}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: r => (
        <Button size="sm" variant="secondary" onClick={() => void openRecon(r)}>
          Rapprochement
        </Button>
      ),
    },
  ];

  const itemCols: Column<ApiReconItem>[] = [
    {
      key: 'lineDate',
      header: 'Date',
      className: STICKY_FIRST,
      render: r => shortDate(r.lineDate),
    },
    { key: 'label', header: 'Libellé', render: r => r.label },
    { key: 'amount', header: 'Montant', align: 'right', render: r => fmt(Number(r.amount)) },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: r => (
        <Badge
          tone={r.status === 'lettre' ? 'success' : r.status === 'justifie' ? 'neutral' : 'danger'}
        >
          {STATUS_LABEL[r.status] ?? r.status}
        </Badge>
      ),
    },
    {
      key: 'justification',
      header: 'Justification',
      render: r =>
        r.status === 'ecart' && canModify ? (
          <Button
            size="sm"
            onClick={() => {
              setJustifying(r);
              setText('');
            }}
          >
            Justifier
          </Button>
        ) : (
          (r.justification ?? '—')
        ),
    },
  ];

  const openGaps = items.filter(i => i.status === 'ecart').length;

  return (
    <div className="space-y-6">
      {error ? <Alert kind="error">{error}</Alert> : null}
      {note ? <Alert kind="success">{note}</Alert> : null}

      <Card title="Comptes bancaires">
        <ul className="mb-4 space-y-1 text-sm">
          {accounts.length === 0 ? <li className="text-muted">Aucun compte bancaire.</li> : null}
          {accounts.map(a => (
            <li key={a.id}>
              <strong>{a.label}</strong> — {a.bankName} ·{' '}
              <span className="font-mono">{a.accountNo}</span>
            </li>
          ))}
        </ul>
        {canCreate ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Input
              label="Numéro de compte"
              value={acc.accountNo}
              onChange={e => setAcc({ ...acc, accountNo: e.target.value })}
            />
            <Input
              label="Banque"
              value={acc.bankName}
              onChange={e => setAcc({ ...acc, bankName: e.target.value })}
            />
            <Input
              label="Libellé"
              value={acc.label}
              onChange={e => setAcc({ ...acc, label: e.target.value })}
            />
            <Input
              label="Compte comptable"
              value={acc.chartAccountCode}
              onChange={e => setAcc({ ...acc, chartAccountCode: e.target.value })}
            />
            <Button
              className="self-end"
              isLoading={busy}
              onClick={() =>
                void run(async () => {
                  await createBankAccountApi(acc);
                  setAcc({ ...acc, accountNo: '', bankName: '', label: '' });
                  await load();
                  return 'Compte bancaire créé.';
                })
              }
            >
              Ajouter
            </Button>
          </div>
        ) : null}
      </Card>

      {canCreate && accounts.length > 0 ? (
        <Card
          title="Importer un relevé"
          subtitle="CSV : date;libellé;montant;référence (une ligne par mouvement)."
        >
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <SearchableSelect
                label="Compte"
                value={accountId}
                onChange={e => setAccountId(e.target.value)}
                options={accounts.map(a => ({ value: a.id, label: a.label }))}
              />
              <Input
                label="Début"
                type="date"
                value={imp.periodStart}
                onChange={e => setImp({ ...imp, periodStart: e.target.value })}
              />
              <Input
                label="Fin"
                type="date"
                value={imp.periodEnd}
                onChange={e => setImp({ ...imp, periodEnd: e.target.value })}
              />
              <Input
                label="Solde d’ouverture"
                type="number"
                value={imp.opening}
                onChange={e => setImp({ ...imp, opening: e.target.value })}
              />
              <Input
                label="Solde de clôture"
                type="number"
                value={imp.closing}
                onChange={e => setImp({ ...imp, closing: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="csv-file" className="text-ink text-sm font-medium">
                Fichier CSV
              </label>
              <input
                id="csv-file"
                type="file"
                accept=".csv,text/csv,text/plain"
                onChange={e => void onCsvFile(e.target.files?.[0])}
                className="text-muted mt-1 block text-sm"
              />
              {imp.csv ? (
                <p className="text-muted mt-1 text-xs">
                  {imp.csv.split(/\r?\n/).filter(Boolean).length} ligne(s) lue(s).
                </p>
              ) : null}
            </div>
            <Button
              isLoading={busy}
              onClick={() =>
                void run(async () => {
                  if (
                    !imp.periodStart ||
                    !imp.periodEnd ||
                    imp.opening === '' ||
                    imp.closing === '' ||
                    !imp.csv
                  ) {
                    throw new Error('Renseignez la période, les soldes et le fichier CSV.');
                  }
                  const res = await importBankStatementApi({
                    bankAccountId: accountId,
                    periodStart: imp.periodStart,
                    periodEnd: imp.periodEnd,
                    openingBalance: Number(imp.opening),
                    closingBalance: Number(imp.closing),
                    csv: imp.csv,
                  });
                  await load();
                  return `Relevé importé : ${res.lines} ligne(s). Lancez le rapprochement.`;
                })
              }
            >
              Importer
            </Button>
          </div>
        </Card>
      ) : null}

      <Card title="Relevés bancaires">
        <DataTable
          columns={stmtCols}
          data={statements}
          rowKey={r => r.id}
          emptyMessage="Aucun relevé importé."
        />
      </Card>

      {current ? (
        <Card
          title="Rapprochement du relevé"
          subtitle={`${shortDate(current.periodStart)} → ${shortDate(current.periodEnd)} · ${openGaps} écart(s) à justifier`}
        >
          <div className="space-y-3">
            {canModify ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  isLoading={busy}
                  onClick={() =>
                    void run(async () => {
                      const r = await reconcileStatementApi(current.id);
                      setItems(await fetchReconciliation(current.id));
                      return `Lettrage automatique : ${r.matched} ligne(s) lettrée(s), ${r.pending} écart(s).`;
                    })
                  }
                >
                  Lancer le lettrage automatique
                </Button>
                <Button
                  isLoading={busy}
                  disabled={openGaps > 0 || items.length === 0}
                  onClick={() =>
                    void run(async () => {
                      await validateStatementApi(current.id);
                      await load();
                      setCurrent(null);
                      return 'Relevé validé.';
                    })
                  }
                >
                  Valider le relevé
                </Button>
              </div>
            ) : null}
            {openGaps > 0 ? (
              <Alert kind="warning">
                Tous les écarts doivent être justifiés avant la validation du relevé.
              </Alert>
            ) : null}
            <DataTable
              columns={itemCols}
              data={items}
              rowKey={r => r.id}
              emptyMessage="Lancez le lettrage pour rapprocher les lignes."
            />
          </div>
        </Card>
      ) : null}

      <Modal
        open={justifying !== null}
        onClose={() => setJustifying(null)}
        title="Justifier l’écart"
        description={
          justifying ? `${justifying.label} — ${fmt(Number(justifying.amount))}` : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setJustifying(null)}>
              Annuler
            </Button>
            <Button
              isLoading={busy}
              onClick={() =>
                void run(async () => {
                  if (!justifying || text.trim().length < 3)
                    throw new Error('Justification obligatoire (3 caractères minimum).');
                  await justifyReconciliationApi(justifying.id, text.trim());
                  if (current) setItems(await fetchReconciliation(current.id));
                  setJustifying(null);
                  return 'Écart justifié.';
                })
              }
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <Input label="Justification" value={text} onChange={e => setText(e.target.value)} />
      </Modal>
    </div>
  );
}
