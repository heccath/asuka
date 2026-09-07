// Tests d'intégration Intégrations (SP17 — migration 0015, US-P-07/08,
// integrations.md §7 « sandbox par défaut, secrets chiffrés »).
// S'exécutent sur la base locale asuka.
// Scénario : tenant TESTIN, utilisateur opérateur.
// Vérifie :
//  1. configureIntegration : SANDBOX par défaut, statut 'configured' ;
//  2. les secrets sont CHIFFRÉS en base (jamais en clair) ;
//  3. la configuration directe en production est refusée ;
//  4. testSandboxIntegration : test échoué si clé absente, puis validé
//     → 'tested' + sandbox_validated_at ;
//  5. activation sans test sandbox validé → refusée ;
//  6. activation après test → environment 'production', statut 'active' ;
//  7. listIntegrations : les secrets ne sont jamais exposés.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';

import {
  activateIntegration,
  configureIntegration,
  listIntegrations,
  testSandboxIntegration,
  type IntegrationView,
} from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let userId: string;

/** Exécute fn dans une transaction type middleware (tenant + user posés). */
async function asRequest(
  ctx: { tenantId: string; userId: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
  await client.query('SELECT app_set_current_user($1)', [ctx.userId]);
  try {
    await requestContext.run(client, fn);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function cleanupTenant(id: string): Promise<void> {
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM integration_configs WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM users WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [id]);
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTIN'");
  if (stale.rows[0]) {
    await cleanupTenant(stale.rows[0].id);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTIN', 'Tenant Integrations', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const u = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, level, email, password_hash, status)
     VALUES ($1, 'operateur', 'integ@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId]
  );
  userId = u.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await cleanupTenant(tenantId);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('intégrations (SP17)', () => {
  it.skipIf(!reachable)('configure en sandbox par défaut (US-P-08)', async () => {
    let view!: IntegrationView;
    await asRequest({ tenantId, userId }, async () => {
      view = await configureIntegration(userId, {
        providerCode: 'WAVE',
        credentials: { apiKey: 'sk_test_wave_1234', username: 'compte-wave' },
        merchantCode: 'SN-WAVE-001',
        thresholds: { min: 500, max: 500000 },
      });
    });
    expect(view.provider.code).toBe('WAVE');
    expect(view.environment).toBe('sandbox');
    expect(view.status).toBe('configured');
    expect(view.merchantCode).toBe('SN-WAVE-001');
    expect(view.hasCredentials).toBe(true);
  });

  it.skipIf(!reachable)('chiffre les secrets en base (intégrations.md §7)', async () => {
    const row = await admin.query<{ raw: Record<string, unknown> }>(
      `SELECT credentials AS raw
       FROM integration_configs
       WHERE tenant_id = $1
         AND provider_id = (SELECT id FROM integration_providers WHERE code = 'WAVE')`,
      [tenantId]
    );
    const raw = row.rows[0]?.raw as Record<string, string> | undefined;
    expect(raw).toBeDefined();
    // apiKey et username (types secret) chiffrés : iv:tag:cipher, jamais en clair.
    for (const key of ['apiKey', 'username']) {
      const value = raw![key];
      expect(value).toBeDefined();
      expect(value).not.toContain(key === 'apiKey' ? 'sk_test_wave_1234' : 'compte-wave');
      expect(value.split(':')).toHaveLength(3);
    }
  });

  it.skipIf(!reachable)('refuse la configuration directe en production (US-P-08)', async () => {
    await expect(
      asRequest({ tenantId, userId }, async () => {
        await configureIntegration(userId, {
          providerCode: 'WAVE',
          environment: 'production',
          credentials: { apiKey: 'sk_prod_x' },
        });
      })
    ).rejects.toThrow(/production/);
  });

  it.skipIf(!reachable)('échec du test sandbox sans clé API ni marchand (US-P-08)', async () => {
    let configId!: string;
    await asRequest({ tenantId, userId }, async () => {
      const v = await configureIntegration(userId, {
        providerCode: 'SMS_GW',
        credentials: {},
      });
      configId = v.id;
    });
    await expect(
      asRequest({ tenantId, userId }, async () => {
        await testSandboxIntegration(userId, configId);
      })
    ).rejects.toThrow(/Sandbox échouée/);
  });

  it.skipIf(!reachable)('valide le test sandbox → tested (US-P-08)', async () => {
    let view!: IntegrationView;
    await asRequest({ tenantId, userId }, async () => {
      const list = await listIntegrations();
      const wave = list.find(i => i.provider.code === 'WAVE')!;
      view = await testSandboxIntegration(userId, wave.id);
    });
    expect(view.status).toBe('tested');
    expect(view.sandboxValidatedAt).not.toBeNull();
  });

  it.skipIf(!reachable)('refuse l’activation sans test sandbox validé (US-P-08)', async () => {
    let smsId!: string;
    await asRequest({ tenantId, userId }, async () => {
      const v = await configureIntegration(userId, {
        providerCode: 'SMS_GW',
        credentials: { apiKey: 'sms_sandbox_key' },
        merchantCode: 'SMS-001',
      });
      smsId = v.id;
    });
    await expect(
      asRequest({ tenantId, userId }, async () => {
        await activateIntegration(userId, smsId);
      })
    ).rejects.toThrow(/test sandbox/);
  });

  it.skipIf(!reachable)('active en production après test (US-P-08)', async () => {
    let view!: IntegrationView;
    await asRequest({ tenantId, userId }, async () => {
      const list = await listIntegrations();
      const wave = list.find(i => i.provider.code === 'WAVE')!;
      view = await activateIntegration(userId, wave.id);
    });
    expect(view.environment).toBe('production');
    expect(view.status).toBe('active');
    expect(view.activatedAt).not.toBeNull();
  });

  it.skipIf(!reachable)('n’expose jamais les secrets (listIntegrations)', async () => {
    let views!: IntegrationView[];
    await asRequest({ tenantId, userId }, async () => {
      views = await listIntegrations();
    });
    const wave = views.find(i => i.provider.code === 'WAVE')!;
    expect((wave as unknown as Record<string, unknown>).credentials).toBeUndefined();
    expect(wave.hasCredentials).toBe(true);
  });
});
