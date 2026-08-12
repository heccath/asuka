// Service Intégrations (SP17 — US-P-08, integrations.md §2-7) :
//  - référentiel des fournisseurs (integration_providers, catalogue partagé) ;
//  - configuration par opérateur : environnement SANDBOX d'abord, secrets
//    chiffrés (AES-256-GCM), statuts configured → tested → active ;
//  - la mise en production exige la validation des tests sandbox (integrations.md §7
//    « sandbox par défaut ») : activeIntegration refuse tant que le sandbox
//    n'a pas été validé.
// Le socle simule les fournisseurs (log console) — l'injection des vrais
// connecteurs se fera via l'interface IntegrationClient (même pattern que
// NotificationSender).
import { and, eq, getTableColumns, sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { integrationConfigs, integrationProviders } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

import { decryptSecret, encryptCredentials } from './crypto.js';

export type IntegrationEnvironment = 'sandbox' | 'production';
export type IntegrationStatus = 'configured' | 'tested' | 'active' | 'suspended';

export interface ConfigureIntegrationInput {
  providerCode: string;
  environment?: IntegrationEnvironment;
  credentials?: Record<string, unknown>;
  merchantCode?: string;
  thresholds?: Record<string, unknown>;
  fees?: Record<string, unknown>;
}

export interface IntegrationView {
  id: string;
  provider: { code: string; name: string; category: string; isAggregator: boolean };
  environment: string;
  status: string;
  merchantCode: string | null;
  sandboxValidatedAt: Date | null;
  activatedAt: Date | null;
  thresholds: unknown;
  fees: unknown;
  hasCredentials: boolean;
}

function toView(row: typeof integrationConfigs.$inferSelect & {
  providerCode: string;
  providerName: string;
  providerCategory: string;
  providerIsAggregator: boolean;
}): IntegrationView {
  return {
    id: row.id,
    provider: {
      code: row.providerCode,
      name: row.providerName,
      category: row.providerCategory,
      isAggregator: row.providerIsAggregator,
    },
    environment: row.environment,
    status: row.status,
    merchantCode: row.merchantCode,
    sandboxValidatedAt: row.sandboxValidatedAt,
    activatedAt: row.activatedAt,
    thresholds: row.thresholds,
    fees: row.fees,
    hasCredentials: Object.keys(row.credentials ?? {}).length > 0,
  };
}

/** Catalogue des fournisseurs (lecture — tous les tenants). */
export async function listProviders(): Promise<unknown[]> {
  const db = getDb();
  return db.select().from(integrationProviders).orderBy(integrationProviders.category, integrationProviders.name);
}

/** Liste des intégrations configurées du tenant courant (les secrets jamais exposés). */
export async function listIntegrations(): Promise<IntegrationView[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: integrationConfigs.id,
      tenantId: integrationConfigs.tenantId,
      providerId: integrationConfigs.providerId,
      environment: integrationConfigs.environment,
      status: integrationConfigs.status,
      credentials: integrationConfigs.credentials,
      merchantCode: integrationConfigs.merchantCode,
      thresholds: integrationConfigs.thresholds,
      fees: integrationConfigs.fees,
      sandboxValidatedAt: integrationConfigs.sandboxValidatedAt,
      activatedAt: integrationConfigs.activatedAt,
      createdAt: integrationConfigs.createdAt,
      updatedAt: integrationConfigs.updatedAt,
      createdBy: integrationConfigs.createdBy,
      updatedBy: integrationConfigs.updatedBy,
      providerCode: integrationProviders.code,
      providerName: integrationProviders.name,
      providerCategory: integrationProviders.category,
      providerIsAggregator: integrationProviders.isAggregator,
    })
    .from(integrationConfigs)
    .innerJoin(integrationProviders, eq(integrationProviders.id, integrationConfigs.providerId))
    .orderBy(integrationProviders.name);
  return rows.map(toView);
}

/**
 * Configure (ou met à jour) une intégration — SANDBOX par défaut (integrations.md §7).
 * Les secrets sont chiffrés avant insertion ; les champs non secrets restent en clair.
 */
export async function configureIntegration(
  actor: string,
  input: ConfigureIntegrationInput
): Promise<IntegrationView> {
  const db = getDb();
  const provider = await db
    .select()
    .from(integrationProviders)
    .where(eq(integrationProviders.code, input.providerCode))
    .limit(1)
    .then(r => r[0]);
  if (!provider) throw new HttpError(`Fournisseur inconnu : ${input.providerCode}`, 404, 'not_found');

  const environment = input.environment ?? 'sandbox';
  if (!['sandbox', 'production'].includes(environment)) {
    throw new HttpError('environment : sandbox | production.', 400, 'bad_request');
  }
  if (environment === 'production') {
    throw new HttpError(
      'La configuration directe en production est refusée : configurer en sandbox puis activer après tests (integrations.md §7).',
      400,
      'bad_request'
    );
  }

  const tenantId = (
    await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
  ).rows[0]?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');

  const encrypted = encryptCredentials(input.credentials ?? {});
  const existing = await db
    .select({ id: integrationConfigs.id })
    .from(integrationConfigs)
    .where(
      and(
        eq(integrationConfigs.tenantId, tenantId),
        eq(integrationConfigs.providerId, provider.id),
        eq(integrationConfigs.environment, environment)
      )
    )
    .limit(1)
    .then(r => r[0]);

  if (existing) {
    await db
      .update(integrationConfigs)
      .set({
        credentials: encrypted,
        merchantCode: input.merchantCode ?? null,
        thresholds: input.thresholds ?? {},
        fees: input.fees ?? {},
        status: 'configured',
        // Nouvelle configuration → la validation sandbox précédente est caduque.
        sandboxValidatedAt: null,
        updatedBy: actor,
        updatedAt: new Date(),
      })
      .where(eq(integrationConfigs.id, existing.id));
    await auditWrite({
      action: 'integrations.updated',
      entityType: 'integration_configs',
      entityId: existing.id,
      after: { provider: provider.code, environment },
    });
    const row = await db
      .select({
        ...getTableColumns(integrationConfigs),
        providerCode: integrationProviders.code,
        providerName: integrationProviders.name,
        providerCategory: integrationProviders.category,
        providerIsAggregator: integrationProviders.isAggregator,
      })
      .from(integrationConfigs)
      .innerJoin(integrationProviders, eq(integrationProviders.id, integrationConfigs.providerId))
      .where(eq(integrationConfigs.id, existing.id))
      .then(r => r[0]);
    return toView(row);
  }

  const inserted = await db
    .insert(integrationConfigs)
    .values({
      tenantId,
      providerId: provider.id,
      environment,
      status: 'configured',
      credentials: encrypted,
      merchantCode: input.merchantCode ?? null,
      thresholds: input.thresholds ?? {},
      fees: input.fees ?? {},
      createdBy: actor,
    })
    .returning({ id: integrationConfigs.id });

  await auditWrite({
    action: 'integrations.configured',
    entityType: 'integration_configs',
    entityId: inserted[0].id,
    after: { provider: provider.code, environment },
  });

  return (await listIntegrations()).find(i => i.id === inserted[0].id)!;
}

/**
 * Teste l'intégration en sandbox (US-P-08 « environnements de test d'abord ») :
 * le socle simule un fournisseur de test (log console) ; la validation met le
 * statut à 'tested' et horodate sandbox_validated_at — prérequis à l'activation.
 */
export async function testSandboxIntegration(actor: string, configId: string): Promise<IntegrationView> {
  const db = getDb();
  const row = await db
    .select()
    .from(integrationConfigs)
    .where(eq(integrationConfigs.id, configId))
    .limit(1)
    .then(r => r[0]);
  if (!row) throw new HttpError('Intégration introuvable.', 404, 'not_found');
  if (row.environment !== 'sandbox') {
    throw new HttpError('Seule une configuration sandbox peut être testée.', 400, 'bad_request');
  }

  // Socle : simulation du fournisseur (log console) — le vrai appel s'injectera
  // via l'interface IntegrationClient (integrations.md §7, même pattern que
  // NotificationSender). La clé API est recherchée sans tenir compte de la casse
  // (le chiffrement préserve la casse d'origine des clés de credentials).
  const creds = row.credentials as Record<string, unknown>;
  const apiKeyEntry = Object.entries(creds).find(([k]) => k.toLowerCase() === 'apikey');
  const apiKey =
    apiKeyEntry && typeof apiKeyEntry[1] === 'string' ? decryptSecret(apiKeyEntry[1]) : undefined;
  // eslint-disable-next-line no-console
  console.log(`[integration sandbox] test ${row.providerId} merchant=${row.merchantCode} apiKey=${apiKey ? '***' : '(absent)'}`);
  if (!apiKey && !row.merchantCode) {
    throw new HttpError(
      'Sandbox échouée : clé API ou numéro marchand manquant.',
      400,
      'bad_request'
    );
  }

  await db
    .update(integrationConfigs)
    .set({ status: 'tested', sandboxValidatedAt: new Date(), updatedBy: actor, updatedAt: new Date() })
    .where(eq(integrationConfigs.id, configId));

  await auditWrite({
    action: 'integrations.sandbox_tested',
    entityType: 'integration_configs',
    entityId: configId,
  });

  return (await listIntegrations()).find(i => i.id === configId)!;
}

/**
 * Active l'intégration en production (US-P-08) — exige un test sandbox validé
 * (integrations.md §7 « la mise en production exige la validation des tests »).
 */
export async function activateIntegration(actor: string, configId: string): Promise<IntegrationView> {
  const db = getDb();
  const row = await db
    .select()
    .from(integrationConfigs)
    .where(eq(integrationConfigs.id, configId))
    .limit(1)
    .then(r => r[0]);
  if (!row) throw new HttpError('Intégration introuvable.', 404, 'not_found');
  if (row.status !== 'tested' || !row.sandboxValidatedAt) {
    throw new HttpError(
      'Activation refusée : le test sandbox doit être validé avant la mise en production.',
      409,
      'conflict'
    );
  }

  await db
    .update(integrationConfigs)
    .set({ environment: 'production', status: 'active', activatedAt: new Date(), updatedBy: actor, updatedAt: new Date() })
    .where(eq(integrationConfigs.id, configId));

  await auditWrite({
    action: 'integrations.activated',
    entityType: 'integration_configs',
    entityId: configId,
  });

  return (await listIntegrations()).find(i => i.id === configId)!;
}

/** Suspension d'une intégration (réversible). */
export async function suspendIntegration(actor: string, configId: string): Promise<IntegrationView> {
  const db = getDb();
  const row = await db
    .select()
    .from(integrationConfigs)
    .where(eq(integrationConfigs.id, configId))
    .limit(1)
    .then(r => r[0]);
  if (!row) throw new HttpError('Intégration introuvable.', 404, 'not_found');

  await db
    .update(integrationConfigs)
    .set({ status: 'suspended', updatedBy: actor, updatedAt: new Date() })
    .where(eq(integrationConfigs.id, configId));

  await auditWrite({
    action: 'integrations.suspended',
    entityType: 'integration_configs',
    entityId: configId,
  });

  return (await listIntegrations()).find(i => i.id === configId)!;
}
