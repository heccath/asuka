// Service des règles métier persistées (plan de finalisation D7).
//
// Une règle = (clé, portée) → valeur JSON validée par le schéma de la clé,
// plage de validité, statut (brouillon / actif / inactif), auteur. Chaque
// changement écrit une ligne d'historique en ajout seul (business_rule_history).
//
// LECTURE PAR LES AUTRES SERVICES : `getRuleValue(key, scope?)` rend la valeur
// effective (règle active la plus spécifique : agence > produit > globale, dans
// sa plage de validité) ou, à défaut, la valeur par défaut du catalogue. Elle ne
// vérifie aucune permission : c'est un appel interne.
import { and, desc, eq, isNull } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { businessRuleHistory, businessRules, products, structures } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

import {
  listRuleDefinitions,
  requireRuleDefinition,
  ruleDefinition,
  type RuleDefinition,
  type RuleKey,
  type RuleValues,
} from './catalog.js';

export type RuleScopeType = 'global' | 'produit' | 'agence';
export type RuleStatus = 'brouillon' | 'actif' | 'inactif';

export interface RuleView {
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
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RuleHistoryView {
  id: string;
  ruleId: string;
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

export interface RuleScope {
  productId?: string | null;
  structureId?: string | null;
}

export interface ResolvedRule<K extends RuleKey = RuleKey> {
  key: K;
  value: RuleValues[K];
  /** D'où vient la valeur : règle d'agence, de produit, globale, ou défaut du catalogue. */
  source: 'agence' | 'produit' | 'global' | 'defaut';
  ruleId: string | null;
}

export interface RuleCreateInput {
  key: string;
  scopeType?: RuleScopeType;
  scopeId?: string | null;
  value: unknown;
  validFrom?: string | null;
  validTo?: string | null;
  status?: RuleStatus;
  reason?: string;
}

export interface RuleUpdateInput {
  value?: unknown;
  validFrom?: string | null;
  validTo?: string | null;
  reason?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function bad(message: string): never {
  throw new HttpError(message, 400, 'bad_request');
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function parseDate(raw: string | null | undefined, name: string): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (!DATE_RE.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) {
    bad(`${name} : date AAAA-MM-JJ attendue.`);
  }
  return raw;
}

function checkRange(from: string | null, to: string | null): void {
  if (from && to && to < from) bad('La fin de validité précède le début de validité.');
}

function toView(row: typeof businessRules.$inferSelect): RuleView {
  const def = ruleDefinitionOrNull(row.key);
  return {
    id: row.id,
    key: row.key,
    label: def?.label ?? row.key,
    scopeType: row.scopeType as RuleScopeType,
    scopeId: row.scopeId,
    value: row.value,
    validFrom: row.validFrom,
    validTo: row.validTo,
    status: row.status as RuleStatus,
    version: row.version,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function ruleDefinitionOrNull(key: string): RuleDefinition | null {
  try {
    return requireRuleDefinition(key);
  } catch {
    return null;
  }
}

async function appendHistory(
  row: typeof businessRules.$inferSelect,
  action: 'creation' | 'modification' | 'activation' | 'desactivation' | 'suppression',
  actor: string | null,
  reason: string | undefined
): Promise<void> {
  const db = getDb();
  await db.insert(businessRuleHistory).values({
    ruleId: row.id,
    version: row.version,
    action,
    value: row.value as never,
    status: row.status,
    validFrom: row.validFrom,
    validTo: row.validTo,
    reason: reason?.trim() || null,
    changedBy: actor,
  });
}

async function loadRule(id: string): Promise<typeof businessRules.$inferSelect> {
  if (!UUID_RE.test(id)) throw new HttpError('Règle introuvable.', 404, 'not_found');
  const db = getDb();
  const rows = await db
    .select()
    .from(businessRules)
    .where(and(eq(businessRules.id, id), isNull(businessRules.deletedAt)))
    .limit(1);
  if (!rows[0]) throw new HttpError('Règle introuvable.', 404, 'not_found');
  return rows[0];
}

/** Catalogue des clés supportées (libellé, défaut, portées) pour l'écran de gestion. */
export function getRuleCatalog(): {
  key: string;
  label: string;
  description: string;
  domain: string;
  scopes: string[];
  defaultValue: unknown;
}[] {
  return listRuleDefinitions().map(d => ({
    key: d.key,
    label: d.label,
    description: d.description,
    domain: d.domain,
    scopes: d.scopes,
    defaultValue: d.defaultValue,
  }));
}

export async function listRules(
  filter: { key?: string; status?: string } = {}
): Promise<RuleView[]> {
  const db = getDb();
  const conditions = [isNull(businessRules.deletedAt)];
  if (filter.key) conditions.push(eq(businessRules.key, filter.key));
  if (filter.status) conditions.push(eq(businessRules.status, filter.status));
  const rows = await db
    .select()
    .from(businessRules)
    .where(and(...conditions))
    .orderBy(businessRules.key, businessRules.scopeType, desc(businessRules.updatedAt));
  return rows.map(toView);
}

export async function getRule(id: string): Promise<RuleView> {
  return toView(await loadRule(id));
}

export async function getRuleHistory(id: string): Promise<RuleHistoryView[]> {
  const db = getDb();
  // L'historique reste lisible même après suppression logique de la règle.
  if (!UUID_RE.test(id)) throw new HttpError('Règle introuvable.', 404, 'not_found');
  const rule = await db.select().from(businessRules).where(eq(businessRules.id, id)).limit(1);
  if (!rule[0]) throw new HttpError('Règle introuvable.', 404, 'not_found');
  const rows = await db
    .select()
    .from(businessRuleHistory)
    .where(eq(businessRuleHistory.ruleId, id))
    .orderBy(desc(businessRuleHistory.version), desc(businessRuleHistory.changedAt));
  return rows.map(r => ({
    id: r.id,
    ruleId: r.ruleId,
    version: r.version,
    action: r.action,
    value: r.value,
    status: r.status as RuleStatus,
    validFrom: r.validFrom,
    validTo: r.validTo,
    reason: r.reason,
    changedBy: r.changedBy,
    changedAt: r.changedAt.toISOString(),
  }));
}

async function checkScopeTarget(scopeType: RuleScopeType, scopeId: string | null): Promise<void> {
  const db = getDb();
  if (scopeType === 'global') {
    if (scopeId) bad('Une règle globale n’a pas de cible (scopeId doit être vide).');
    return;
  }
  if (!scopeId || !UUID_RE.test(scopeId)) {
    bad(`scopeId : identifiant du ${scopeType === 'produit' ? 'produit' : 'structure'} requis.`);
  }
  if (scopeType === 'produit') {
    const r = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, scopeId))
      .limit(1);
    if (!r[0]) bad('Produit cible introuvable.');
  } else {
    const r = await db
      .select({ id: structures.id })
      .from(structures)
      .where(and(eq(structures.id, scopeId), isNull(structures.deletedAt)))
      .limit(1);
    if (!r[0]) bad('Agence cible introuvable.');
  }
}

export async function createRule(actor: string, input: RuleCreateInput): Promise<RuleView> {
  const def = requireRuleDefinition(input.key);
  const scopeType = input.scopeType ?? 'global';
  if (!['global', 'produit', 'agence'].includes(scopeType)) {
    bad('scopeType : global | produit | agence.');
  }
  if (!def.scopes.includes(scopeType)) {
    bad(`La règle ${def.key} n’accepte pas la portée « ${scopeType} ».`);
  }
  const scopeId = scopeType === 'global' ? null : (input.scopeId ?? null);
  await checkScopeTarget(scopeType, scopeId);
  const value = def.validate(input.value);
  const validFrom = parseDate(input.validFrom, 'validFrom');
  const validTo = parseDate(input.validTo, 'validTo');
  checkRange(validFrom, validTo);
  const status = input.status ?? 'brouillon';
  if (!['brouillon', 'actif', 'inactif'].includes(status))
    bad('status : brouillon | actif | inactif.');

  const db = getDb();
  const dup = await db
    .select({ id: businessRules.id })
    .from(businessRules)
    .where(
      and(
        eq(businessRules.key, def.key),
        eq(businessRules.scopeType, scopeType),
        scopeId ? eq(businessRules.scopeId, scopeId) : isNull(businessRules.scopeId),
        isNull(businessRules.deletedAt)
      )
    )
    .limit(1);
  if (dup[0]) {
    throw new HttpError(
      'Une règle existe déjà pour cette clé et cette portée : modifiez-la.',
      409,
      'conflict'
    );
  }

  const inserted = await db
    .insert(businessRules)
    .values({
      key: def.key,
      scopeType,
      scopeId,
      value: value as never,
      validFrom,
      validTo,
      status,
      version: 1,
      createdBy: actor,
      updatedBy: actor,
    })
    .returning();
  const row = inserted[0];
  await appendHistory(row, 'creation', actor, input.reason);
  await auditWrite({
    action: 'rules.created',
    entityType: 'business_rules',
    entityId: row.id,
    after: { key: row.key, scopeType, scopeId, value, status },
  });
  return toView(row);
}

export async function updateRule(
  actor: string,
  id: string,
  input: RuleUpdateInput
): Promise<RuleView> {
  const row = await loadRule(id);
  const def = requireRuleDefinition(row.key);
  const value = input.value === undefined ? row.value : def.validate(input.value);
  const validFrom =
    input.validFrom === undefined ? row.validFrom : parseDate(input.validFrom, 'validFrom');
  const validTo = input.validTo === undefined ? row.validTo : parseDate(input.validTo, 'validTo');
  checkRange(validFrom, validTo);

  const db = getDb();
  const updated = await db
    .update(businessRules)
    .set({
      value: value as never,
      validFrom,
      validTo,
      version: row.version + 1,
      updatedBy: actor,
      updatedAt: new Date(),
    })
    .where(eq(businessRules.id, id))
    .returning();
  await appendHistory(updated[0], 'modification', actor, input.reason);
  await auditWrite({
    action: 'rules.updated',
    entityType: 'business_rules',
    entityId: id,
    before: {
      value: row.value,
      validFrom: row.validFrom,
      validTo: row.validTo,
      version: row.version,
    },
    after: { value, validFrom, validTo, version: updated[0].version },
  });
  return toView(updated[0]);
}

/** Active ou désactive une règle (cycle de vie), avec trace dans l'historique. */
export async function setRuleStatus(
  actor: string,
  id: string,
  status: 'actif' | 'inactif',
  reason?: string
): Promise<RuleView> {
  const row = await loadRule(id);
  if (row.status === status) {
    throw new HttpError(
      `La règle est déjà ${status === 'actif' ? 'active' : 'inactive'}.`,
      409,
      'conflict'
    );
  }
  const db = getDb();
  const updated = await db
    .update(businessRules)
    .set({ status, version: row.version + 1, updatedBy: actor, updatedAt: new Date() })
    .where(eq(businessRules.id, id))
    .returning();
  await appendHistory(
    updated[0],
    status === 'actif' ? 'activation' : 'desactivation',
    actor,
    reason
  );
  await auditWrite({
    action: status === 'actif' ? 'rules.activated' : 'rules.deactivated',
    entityType: 'business_rules',
    entityId: id,
    before: { status: row.status },
    after: { status },
  });
  return toView(updated[0]);
}

/** Suppression logique (deleted_at) ; l'historique reste consultable. */
export async function deleteRule(actor: string, id: string, reason?: string): Promise<void> {
  const row = await loadRule(id);
  const db = getDb();
  const updated = await db
    .update(businessRules)
    .set({
      deletedAt: new Date(),
      status: 'inactif',
      version: row.version + 1,
      updatedBy: actor,
      updatedAt: new Date(),
    })
    .where(eq(businessRules.id, id))
    .returning();
  await appendHistory(updated[0], 'suppression', actor, reason);
  await auditWrite({
    action: 'rules.deleted',
    entityType: 'business_rules',
    entityId: id,
    before: { key: row.key, scopeType: row.scopeType, value: row.value },
  });
}

/**
 * Règle effective pour une clé et une portée, avec sa provenance.
 * Priorité : agence > produit > globale ; seules comptent les règles actives dont
 * la plage de validité couvre `at` (aujourd'hui par défaut). Sinon : défaut du catalogue.
 */
export async function resolveRule<K extends RuleKey>(
  key: K,
  scope: RuleScope = {},
  at: string = today()
): Promise<ResolvedRule<K>> {
  const def = ruleDefinition(key);
  const db = getDb();
  const rows = await db
    .select()
    .from(businessRules)
    .where(
      and(
        eq(businessRules.key, key),
        eq(businessRules.status, 'actif'),
        isNull(businessRules.deletedAt)
      )
    );
  const live = rows.filter(
    r => (!r.validFrom || r.validFrom <= at) && (!r.validTo || r.validTo >= at)
  );
  const candidates: { source: 'agence' | 'produit' | 'global'; row?: (typeof rows)[number] }[] = [
    {
      source: 'agence',
      row: scope.structureId
        ? live.find(r => r.scopeType === 'agence' && r.scopeId === scope.structureId)
        : undefined,
    },
    {
      source: 'produit',
      row: scope.productId
        ? live.find(r => r.scopeType === 'produit' && r.scopeId === scope.productId)
        : undefined,
    },
    { source: 'global', row: live.find(r => r.scopeType === 'global') },
  ];
  for (const c of candidates) {
    if (c.row) {
      return { key, value: c.row.value as RuleValues[K], source: c.source, ruleId: c.row.id };
    }
  }
  return { key, value: def.defaultValue, source: 'defaut', ruleId: null };
}

/**
 * Valeur effective d'une règle métier (valeur par défaut du catalogue si aucune
 * règle active ne s'applique). C'est le point d'entrée des services caisse,
 * épargne, recouvrement et crédit.
 */
export async function getRuleValue<K extends RuleKey>(
  key: K,
  scope: RuleScope = {}
): Promise<RuleValues[K]> {
  return (await resolveRule(key, scope)).value;
}
