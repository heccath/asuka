// Client des règles métier (D7) — /api/v1/rules/*. Gates serveur :
// parametrage.lire (catalogue, liste, historique) / parametrage.configurer (écriture).
// Contient aussi les conversions formulaire ⇄ valeur JSON et les libellés lisibles
// (fonctions pures, testées sans réseau).
import { apiFetch } from './api';

export type RuleScopeType = 'global' | 'produit' | 'agence';
export type RuleStatus = 'brouillon' | 'actif' | 'inactif';

export interface RuleCatalogEntry {
  key: string;
  label: string;
  description: string;
  domain: string;
  scopes: RuleScopeType[];
  defaultValue: unknown;
}

export interface ApiRule {
  id: string;
  key: string;
  label: string;
  scopeType: RuleScopeType;
  scopeId: string | null;
  value: unknown;
  validFrom: string | null;
  validTo: string | null;
  status: RuleStatus;
  version: number;
  updatedAt: string;
}

export interface ApiRuleHistory {
  id: string;
  version: number;
  action: string;
  value: unknown;
  status: RuleStatus;
  validFrom: string | null;
  validTo: string | null;
  reason: string | null;
  changedBy: string | null;
  changedAt: string;
}

export interface RuleWriteInput {
  key?: string;
  scopeType?: RuleScopeType;
  scopeId?: string | null;
  value?: unknown;
  validFrom?: string | null;
  validTo?: string | null;
  status?: RuleStatus;
  reason?: string;
}

export async function fetchRuleCatalog(): Promise<RuleCatalogEntry[]> {
  const res = await apiFetch<{ catalog: RuleCatalogEntry[] }>('/api/v1/rules/catalog');
  return res.catalog;
}

export async function fetchRules(): Promise<ApiRule[]> {
  const res = await apiFetch<{ rules: ApiRule[] }>('/api/v1/rules');
  return res.rules;
}

export async function fetchRuleHistory(id: string): Promise<ApiRuleHistory[]> {
  const res = await apiFetch<{ history: ApiRuleHistory[] }>(`/api/v1/rules/${id}/history`);
  return res.history;
}

export async function createRuleApi(input: RuleWriteInput): Promise<ApiRule> {
  const res = await apiFetch<{ rule: ApiRule }>('/api/v1/rules', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.rule;
}

export async function updateRuleApi(id: string, input: RuleWriteInput): Promise<ApiRule> {
  const res = await apiFetch<{ rule: ApiRule }>(`/api/v1/rules/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return res.rule;
}

export async function setRuleStatusApi(
  id: string,
  status: 'actif' | 'inactif',
  reason?: string
): Promise<ApiRule> {
  const res = await apiFetch<{ rule: ApiRule }>(
    `/api/v1/rules/${id}/${status === 'actif' ? 'activate' : 'deactivate'}`,
    { method: 'POST', body: JSON.stringify({ reason }) }
  );
  return res.rule;
}

export async function deleteRuleApi(id: string, reason?: string): Promise<void> {
  const qs = reason ? `?reason=${encodeURIComponent(reason)}` : '';
  await apiFetch<{ ok: boolean }>(`/api/v1/rules/${id}${qs}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// Formulaire ⇄ valeur
// ---------------------------------------------------------------------------

/** État de formulaire commun : champs simples + lignes (deux colonnes) pour les listes. */
export interface RuleDraft {
  simple: Record<string, string>;
  rows: { a: string; b: string }[];
}

export const ESCALATION_LABELS: Record<string, string> = {
  sms: 'SMS',
  appel: 'Appel',
  lettre: 'Lettre',
  visite: 'Visite',
  mobilisation_caution: 'Mobilisation de la caution',
  mise_en_demeure: 'Mise en demeure',
};

export const RULE_STATUS_LABEL: Record<RuleStatus, string> = {
  brouillon: 'Brouillon',
  actif: 'Active',
  inactif: 'Inactive',
};

export const RULE_ACTION_LABEL: Record<string, string> = {
  creation: 'Création',
  modification: 'Modification',
  activation: 'Activation',
  desactivation: 'Désactivation',
  suppression: 'Suppression',
};

function obj(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}

function num(v: unknown): string {
  return typeof v === 'number' ? String(v) : '';
}

/** Valeur JSON de la règle → état de formulaire. */
export function valueToDraft(key: string, value: unknown): RuleDraft {
  const o = obj(value);
  switch (key) {
    case 'caisse.plafond_operation':
      return {
        simple: {
          montant: num(o.montant),
          devise: typeof o.devise === 'string' ? o.devise : 'XOF',
        },
        rows: [],
      };
    case 'epargne.plafond_retrait':
      return {
        simple: { parOperation: num(o.parOperation), journalier: num(o.journalier) },
        rows: [],
      };
    case 'recouvrement.escalade':
      return {
        simple: {},
        rows: (Array.isArray(o.etapes) ? o.etapes : []).map(e => ({
          a: num(obj(e).jour),
          b: String(obj(e).action ?? 'sms'),
        })),
      };
    case 'credit.seuils_delegation':
      return {
        simple: {},
        rows: (Array.isArray(o.paliers) ? o.paliers : []).map(p => ({
          a: num(obj(p).jusqua),
          b: String(obj(p).role ?? ''),
        })),
      };
    case 'credit.reechelonnements_max':
      return { simple: { max: num(o.max) }, rows: [] };
    default:
      return { simple: {}, rows: [] };
  }
}

function parseNumber(raw: string | undefined, name: string, optional = false): number | null {
  const text = (raw ?? '').replace(/\s/g, '').replace(',', '.');
  if (text === '') {
    if (optional) return null;
    throw new Error(`${name} : valeur requise.`);
  }
  const n = Number(text);
  if (!Number.isFinite(n)) throw new Error(`${name} : nombre invalide.`);
  return n;
}

/**
 * État de formulaire → valeur JSON envoyée à l'API. Ne valide que la forme
 * (nombres) : les règles de fond sont validées par le serveur, qui fait foi.
 * Lève une Error au message lisible.
 */
export function draftToValue(key: string, draft: RuleDraft): unknown {
  switch (key) {
    case 'caisse.plafond_operation':
      return {
        montant: parseNumber(draft.simple.montant, 'Montant'),
        devise: (draft.simple.devise || 'XOF').toUpperCase(),
      };
    case 'epargne.plafond_retrait':
      return {
        parOperation: parseNumber(draft.simple.parOperation, 'Plafond par opération', true),
        journalier: parseNumber(draft.simple.journalier, 'Plafond journalier', true),
      };
    case 'recouvrement.escalade':
      return {
        etapes: draft.rows.map((r, i) => ({
          jour: parseNumber(r.a, `Étape ${i + 1} (jour)`),
          action: r.b,
        })),
      };
    case 'credit.seuils_delegation':
      return {
        paliers: draft.rows.map((r, i) => ({
          jusqua:
            i === draft.rows.length - 1 ? null : parseNumber(r.a, `Palier ${i + 1} (plafond)`),
          role: r.b.trim(),
        })),
      };
    case 'credit.reechelonnements_max':
      return { max: parseNumber(draft.simple.max, 'Nombre maximal') };
    default:
      throw new Error(`Clé de règle inconnue : ${key}.`);
  }
}

function fmtAmount(n: unknown, devise = 'XOF'): string {
  if (typeof n !== 'number') return '—';
  const unit = devise === 'XOF' ? 'FCFA' : devise;
  return `${n.toLocaleString('fr-FR')} ${unit}`;
}

/** Résumé lisible d'une valeur de règle (liste, historique). */
export function summarizeRule(key: string, value: unknown): string {
  const o = obj(value);
  switch (key) {
    case 'caisse.plafond_operation':
      return `Double validation au-delà de ${fmtAmount(o.montant, String(o.devise ?? 'XOF'))}`;
    case 'epargne.plafond_retrait': {
      const parts: string[] = [];
      if (typeof o.parOperation === 'number')
        parts.push(`${fmtAmount(o.parOperation)} par retrait`);
      if (typeof o.journalier === 'number') parts.push(`${fmtAmount(o.journalier)} par jour`);
      return parts.join(' · ') || 'Aucun plafond';
    }
    case 'recouvrement.escalade':
      return (Array.isArray(o.etapes) ? o.etapes : [])
        .map(
          e =>
            `J+${String(obj(e).jour)} ${ESCALATION_LABELS[String(obj(e).action)] ?? String(obj(e).action)}`
        )
        .join(' · ');
    case 'credit.seuils_delegation':
      return (Array.isArray(o.paliers) ? o.paliers : [])
        .map(p => {
          const limit = obj(p).jusqua;
          return typeof limit === 'number'
            ? `≤ ${fmtAmount(limit)} : ${String(obj(p).role)}`
            : `au-delà : ${String(obj(p).role)}`;
        })
        .join(' · ');
    case 'credit.reechelonnements_max':
      return o.max === 0
        ? 'Rééchelonnement interdit'
        : `${String(o.max)} rééchelonnement(s) par contrat`;
    default:
      return JSON.stringify(value);
  }
}

/** Plage de validité lisible. */
export function describeValidity(from: string | null, to: string | null): string {
  if (!from && !to) return 'Sans limite';
  if (from && to) return `Du ${from} au ${to}`;
  return from ? `À partir du ${from}` : `Jusqu’au ${to}`;
}
