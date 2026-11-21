// Gestion des règles métier (D7) : liste, création, modification, historique,
// activation / désactivation. Chemin nominal = API réelle /api/v1/rules ;
// en « Explorer la démo », la liste est fictive et en lecture seule.
'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  createRuleApi,
  deleteRuleApi,
  describeValidity,
  draftToValue,
  fetchRuleCatalog,
  fetchRuleHistory,
  fetchRules,
  RULE_ACTION_LABEL,
  RULE_STATUS_LABEL,
  setRuleStatusApi,
  summarizeRule,
  updateRuleApi,
  valueToDraft,
  ESCALATION_LABELS,
  type ApiRule,
  type ApiRuleHistory,
  type RuleCatalogEntry,
  type RuleDraft,
  type RuleScopeType,
  type RuleStatus,
} from '../../lib/rules';
import { Badge, Button, Card, DataTable, Input, Modal, Select, type Column } from '../ui';

export interface ScopeOption {
  id: string;
  name: string;
}

export interface RulesPanelProps {
  isDemo: boolean;
  canConfigure: boolean;
  products: ScopeOption[];
  structures: ScopeOption[];
}

const DEMO_RULES: [string, string][] = [
  ['Plafond d’opération de caisse', 'Double validation au-delà de 250 000 FCFA'],
  ['Délais d’escalade de relance', 'J+1 SMS · J+3 Appel · J+7 Lettre'],
  ['Rééchelonnements maximaux', '1 rééchelonnement(s) par contrat'],
];

const SCOPE_LABEL: Record<RuleScopeType, string> = {
  global: 'Globale',
  produit: 'Produit',
  agence: 'Agence',
};

const STATUS_TONE: Record<RuleStatus, 'success' | 'neutral' | 'warning'> = {
  actif: 'success',
  inactif: 'neutral',
  brouillon: 'warning',
};

function errMsg(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Opération impossible — réessayez.';
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

type EditorState = { mode: 'create' } | { mode: 'edit'; rule: ApiRule } | null;

export function RulesPanel({ isDemo, canConfigure, products, structures }: RulesPanelProps) {
  const [catalog, setCatalog] = useState<RuleCatalogEntry[]>([]);
  const [rules, setRules] = useState<ApiRule[]>([]);
  const [loading, setLoading] = useState(!isDemo);
  const [error, setError] = useState<string | null>(null);

  const [editor, setEditor] = useState<EditorState>(null);
  const [key, setKey] = useState('');
  const [scopeType, setScopeType] = useState<RuleScopeType>('global');
  const [scopeId, setScopeId] = useState('');
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  const [activate, setActivate] = useState('brouillon');
  const [reason, setReason] = useState('');
  const [draft, setDraft] = useState<RuleDraft>({ simple: {}, rows: [] });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [historyRule, setHistoryRule] = useState<ApiRule | null>(null);
  const [history, setHistory] = useState<ApiRuleHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    Promise.all([fetchRuleCatalog(), fetchRules()])
      .then(([c, r]) => {
        if (cancelled) return;
        setCatalog(c);
        setRules(r);
      })
      .catch(err => {
        if (!cancelled) setError(errMsg(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  const entry = catalog.find(c => c.key === key);

  const selectKey = (k: string, resetValue = true) => {
    setKey(k);
    const def = catalog.find(c => c.key === k);
    if (def) {
      if (!def.scopes.includes(scopeType)) setScopeType('global');
      if (resetValue) setDraft(valueToDraft(k, def.defaultValue));
    }
  };

  const openCreate = () => {
    const first = catalog[0];
    setEditor({ mode: 'create' });
    setScopeType('global');
    setScopeId('');
    setValidFrom('');
    setValidTo('');
    setActivate('brouillon');
    setReason('');
    setFormError(null);
    if (first) {
      setKey(first.key);
      setDraft(valueToDraft(first.key, first.defaultValue));
    }
  };

  const openEdit = (rule: ApiRule) => {
    setEditor({ mode: 'edit', rule });
    setKey(rule.key);
    setScopeType(rule.scopeType);
    setScopeId(rule.scopeId ?? '');
    setValidFrom(rule.validFrom ?? '');
    setValidTo(rule.validTo ?? '');
    setReason('');
    setFormError(null);
    setDraft(valueToDraft(rule.key, rule.value));
  };

  const save = async () => {
    if (!editor) return;
    setBusy(true);
    setFormError(null);
    try {
      const value = draftToValue(key, draft);
      if (editor.mode === 'create') {
        const created = await createRuleApi({
          key,
          scopeType,
          scopeId: scopeType === 'global' ? null : scopeId || null,
          value,
          validFrom: validFrom || null,
          validTo: validTo || null,
          status: activate as RuleStatus,
          reason: reason || undefined,
        });
        setRules(prev => [...prev, created]);
      } else {
        const updated = await updateRuleApi(editor.rule.id, {
          value,
          validFrom: validFrom || null,
          validTo: validTo || null,
          reason: reason || undefined,
        });
        setRules(prev => prev.map(r => (r.id === updated.id ? updated : r)));
      }
      setEditor(null);
    } catch (err) {
      setFormError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (rule: ApiRule) => {
    setError(null);
    try {
      const updated = await setRuleStatusApi(
        rule.id,
        rule.status === 'actif' ? 'inactif' : 'actif'
      );
      setRules(prev => prev.map(r => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const remove = async (rule: ApiRule) => {
    setError(null);
    try {
      await deleteRuleApi(rule.id);
      setRules(prev => prev.filter(r => r.id !== rule.id));
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const openHistory = async (rule: ApiRule) => {
    setHistoryRule(rule);
    setHistory([]);
    setHistoryLoading(true);
    try {
      setHistory(await fetchRuleHistory(rule.id));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setHistoryLoading(false);
    }
  };

  const scopeName = (rule: ApiRule): string => {
    if (rule.scopeType === 'global') return SCOPE_LABEL.global;
    const list = rule.scopeType === 'produit' ? products : structures;
    return `${SCOPE_LABEL[rule.scopeType]} · ${list.find(o => o.id === rule.scopeId)?.name ?? '—'}`;
  };

  const columns: Column<ApiRule>[] = [
    {
      key: 'regle',
      header: 'Règle',
      render: r => (
        <span className="block">
          <span className="font-medium">{r.label}</span>
          <span className="text-muted block text-xs">{summarizeRule(r.key, r.value)}</span>
        </span>
      ),
    },
    { key: 'portee', header: 'Portée', render: r => scopeName(r) },
    { key: 'validite', header: 'Validité', render: r => describeValidity(r.validFrom, r.validTo) },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: r => (
        <Badge tone={STATUS_TONE[r.status]}>
          {RULE_STATUS_LABEL[r.status]} · v{r.version}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: r => (
        <span className="flex flex-wrap items-center justify-end gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => void openHistory(r)}>
            Historique
          </Button>
          {canConfigure ? (
            <>
              <Button size="sm" variant="secondary" onClick={() => openEdit(r)}>
                Modifier
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void toggle(r)}>
                {r.status === 'actif' ? 'Désactiver' : 'Activer'}
              </Button>
              <Button size="sm" variant="danger-soft" onClick={() => void remove(r)}>
                Supprimer
              </Button>
            </>
          ) : null}
        </span>
      ),
    },
  ];

  const setSimple = (name: string, value: string) =>
    setDraft(d => ({ ...d, simple: { ...d.simple, [name]: value } }));
  const setRow = (i: number, patch: Partial<{ a: string; b: string }>) =>
    setDraft(d => ({ ...d, rows: d.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const addRow = () =>
    setDraft(d => ({
      ...d,
      rows: [...d.rows, { a: '', b: key === 'recouvrement.escalade' ? 'sms' : '' }],
    }));
  const removeRow = (i: number) =>
    setDraft(d => ({ ...d, rows: d.rows.filter((_, j) => j !== i) }));

  const valueFields = () => {
    switch (key) {
      case 'caisse.plafond_operation':
        return (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Montant"
              inputMode="numeric"
              value={draft.simple.montant ?? ''}
              onChange={e => setSimple('montant', e.target.value)}
              hint="Au-delà, la double validation est exigée."
            />
            <Input
              label="Devise (code ISO)"
              value={draft.simple.devise ?? 'XOF'}
              onChange={e => setSimple('devise', e.target.value)}
            />
          </div>
        );
      case 'epargne.plafond_retrait':
        return (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Plafond par retrait"
              inputMode="numeric"
              value={draft.simple.parOperation ?? ''}
              onChange={e => setSimple('parOperation', e.target.value)}
              hint="Laisser vide : pas de plafond."
            />
            <Input
              label="Plafond par jour"
              inputMode="numeric"
              value={draft.simple.journalier ?? ''}
              onChange={e => setSimple('journalier', e.target.value)}
              hint="Laisser vide : pas de plafond."
            />
          </div>
        );
      case 'credit.reechelonnements_max':
        return (
          <Input
            label="Rééchelonnements maximaux par contrat"
            inputMode="numeric"
            value={draft.simple.max ?? ''}
            onChange={e => setSimple('max', e.target.value)}
            hint="0 : rééchelonnement interdit (10 au plus)."
          />
        );
      case 'recouvrement.escalade':
      case 'credit.seuils_delegation': {
        const escal = key === 'recouvrement.escalade';
        return (
          <fieldset className="space-y-3">
            <legend className="text-ink mb-1 text-sm font-medium">
              {escal ? 'Étapes de relance' : 'Paliers par montant (le dernier est sans plafond)'}
            </legend>
            {draft.rows.map((row, i) => {
              const last = !escal && i === draft.rows.length - 1;
              return (
                <div
                  key={i}
                  className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_1.4fr_auto]"
                >
                  <Input
                    label={escal ? 'Jour de retard (J+)' : 'Jusqu’à (montant)'}
                    inputMode="numeric"
                    value={last ? '' : row.a}
                    disabled={last}
                    placeholder={last ? 'Sans plafond' : undefined}
                    onChange={e => setRow(i, { a: e.target.value })}
                  />
                  {escal ? (
                    <Select
                      label="Action"
                      value={row.b}
                      onChange={e => setRow(i, { b: e.target.value })}
                      options={Object.entries(ESCALATION_LABELS).map(([value, label]) => ({
                        value,
                        label,
                      }))}
                    />
                  ) : (
                    <Input
                      label="Rôle habilité (code)"
                      value={row.b}
                      onChange={e => setRow(i, { b: e.target.value })}
                    />
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Retirer la ligne ${i + 1}`}
                    onClick={() => removeRow(i)}
                  >
                    Retirer
                  </Button>
                </div>
              );
            })}
            <Button size="sm" variant="secondary" onClick={addRow}>
              {escal ? 'Ajouter une étape' : 'Ajouter un palier'}
            </Button>
          </fieldset>
        );
      }
      default:
        return null;
    }
  };

  const scopeOptions = (entry?.scopes ?? ['global']).map(s => ({
    value: s,
    label: SCOPE_LABEL[s],
  }));
  const targetOptions = scopeType === 'produit' ? products : structures;

  return (
    <>
      <Card
        title="Règles métier"
        subtitle="Plafonds, relances, délégations — valeurs versionnées, par défaut ou par produit / agence"
        actions={
          !isDemo && canConfigure ? (
            <Button size="sm" onClick={openCreate} disabled={catalog.length === 0}>
              Nouvelle règle
            </Button>
          ) : undefined
        }
      >
        {error ? (
          <p role="alert" className="text-danger mb-3 text-sm">
            {error}
          </p>
        ) : null}
        {isDemo ? (
          <>
            <ul className="divide-hairline divide-y text-sm">
              {DEMO_RULES.map(([k, v]) => (
                <li key={k} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:justify-between">
                  <span className="font-medium">{k}</span>
                  <span className="text-muted">{v}</span>
                </li>
              ))}
            </ul>
            <p className="text-muted mt-3 text-xs">Données fictives (démo) : lecture seule.</p>
          </>
        ) : (
          <DataTable
            columns={columns}
            data={rules}
            rowKey={r => r.id}
            loading={loading}
            emptyMessage="Aucune règle enregistrée : les valeurs par défaut s’appliquent."
          />
        )}
      </Card>

      <Modal
        open={editor !== null}
        onClose={() => setEditor(null)}
        size="lg"
        title={editor?.mode === 'create' ? 'Nouvelle règle métier' : 'Modifier la règle'}
        description={entry?.description}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditor(null)}>
              Annuler
            </Button>
            <Button isLoading={busy} onClick={() => void save()}>
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {formError ? (
            <p
              role="alert"
              className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
            >
              {formError}
            </p>
          ) : null}
          <Select
            label="Règle"
            value={key}
            disabled={editor?.mode === 'edit'}
            onChange={e => selectKey(e.target.value)}
            options={catalog.map(c => ({ value: c.key, label: c.label }))}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Portée"
              value={scopeType}
              disabled={editor?.mode === 'edit'}
              onChange={e => {
                setScopeType(e.target.value as RuleScopeType);
                setScopeId('');
              }}
              options={scopeOptions}
            />
            {scopeType !== 'global' ? (
              <Select
                label={scopeType === 'produit' ? 'Produit' : 'Agence'}
                value={scopeId}
                disabled={editor?.mode === 'edit'}
                onChange={e => setScopeId(e.target.value)}
                placeholder="Choisir…"
                options={targetOptions.map(o => ({ value: o.id, label: o.name }))}
              />
            ) : null}
          </div>
          {valueFields()}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label="Valide à partir du"
              type="date"
              value={validFrom}
              onChange={e => setValidFrom(e.target.value)}
            />
            <Input
              label="Valide jusqu’au"
              type="date"
              value={validTo}
              onChange={e => setValidTo(e.target.value)}
            />
            {editor?.mode === 'create' ? (
              <Select
                label="État à la création"
                value={activate}
                onChange={e => setActivate(e.target.value)}
                options={[
                  { value: 'brouillon', label: 'Brouillon (non appliquée)' },
                  { value: 'actif', label: 'Active immédiatement' },
                ]}
              />
            ) : null}
          </div>
          <Input
            label="Motif (tracé dans l’historique)"
            value={reason}
            onChange={e => setReason(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={historyRule !== null}
        onClose={() => setHistoryRule(null)}
        size="lg"
        title={`Historique — ${historyRule?.label ?? ''}`}
        description="Chaque changement est conservé ; l’historique n’est jamais modifié."
        footer={
          <Button variant="secondary" onClick={() => setHistoryRule(null)}>
            Fermer
          </Button>
        }
      >
        {historyLoading ? (
          <p className="text-muted text-sm">Chargement…</p>
        ) : (
          <ol className="space-y-3">
            {history.map(h => (
              <li key={h.id} className="border-hairline rounded-xl border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    v{h.version} · {RULE_ACTION_LABEL[h.action] ?? h.action}
                  </span>
                  <span className="text-muted text-xs">{formatDate(h.changedAt)}</span>
                </div>
                <p className="text-muted mt-1">
                  {historyRule ? summarizeRule(historyRule.key, h.value) : ''} ·{' '}
                  {RULE_STATUS_LABEL[h.status]} · {describeValidity(h.validFrom, h.validTo)}
                </p>
                {h.reason ? <p className="mt-1">Motif : {h.reason}</p> : null}
              </li>
            ))}
          </ol>
        )}
      </Modal>
    </>
  );
}
