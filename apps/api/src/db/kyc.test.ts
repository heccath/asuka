// Tests d'intégration du parcours Clients & KYC (SP3–4 — migration 0008).
// S'exécutent sur la base locale asuka (comme access.test.ts / access2.test.ts).
// Scénario : tenant TESTK, agence (zone), agent KYC, prospects.
// Vérifie :
//  1. registerProspect : création prospect + aml_status (gel si sanctioned_persons) ;
//  2. addClientDocument : pièce attachée (OCR conservé) ;
//  3. decideKyc 'valide' → prospect_qualifie, kyc_checks tracé ;
//  4. decideKyc 'refuse' → motif obligatoire, kyc_refusals tracé, audit ;
//  5. pièce expirée → blocage de la validation (US-C-06).
//
// NB : le client `admin` (postgres) est une connexion séparée — il ne voit que
// les données COMMITées. Les vérifications admin sont donc faites APRÈS la
// transaction (asRequest), jamais dans la transaction.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { addClientDocument, convertToClient, decideKyc, registerProspect } from '../kyc/service.js';

import { requestContext } from './context.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let agenceId: string;
let agentId: string;

async function asRequest(
  ctx: { tenantId: string; structureId?: string; userId?: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
  if (ctx.structureId) {
    await client.query('SELECT app_set_current_structure($1)', [ctx.structureId]);
  }
  if (ctx.userId) {
    await client.query('SELECT app_set_current_user($1)', [ctx.userId]);
  }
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

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTK', 'Tenant KYC', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone) VALUES ($1, 'agence', 'Agence K', 'Dakar') RETURNING id`,
    [tenantId]
  );
  agenceId = s.rows[0].id;
  const u = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'agentk@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, agenceId]
  );
  agentId = u.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [tenantId]);
    await admin.query(`DELETE FROM kyc_refusals WHERE tenant_id = $1::uuid`, [tenantId]);
    await admin.query(
      `DELETE FROM kyc_checks WHERE client_id IN
       (SELECT id FROM clients WHERE tenant_id = $1::uuid)`,
      [tenantId]
    );
    await admin.query(
      `DELETE FROM client_documents WHERE client_id IN
       (SELECT id FROM clients WHERE tenant_id = $1::uuid)`,
      [tenantId]
    );
    await admin.query(`DELETE FROM clients WHERE tenant_id = $1::uuid`, [tenantId]);
    await admin.query(`DELETE FROM users WHERE id = $1::uuid`, [agentId]);
    await admin.query(`DELETE FROM structures WHERE tenant_id = $1::uuid`, [tenantId]);
    await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [tenantId]);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

async function getClient(clientId: string): Promise<Record<string, string | null>> {
  const rows = await admin.query<Record<string, string | null>>(
    `SELECT status, kyc_status AS kyc, aml_status AS aml, structure_id AS sid,
            kyc_refusal_motif AS motif
     FROM clients WHERE id = $1::uuid`,
    [clientId]
  );
  return rows.rows[0] ?? {};
}

describe('Parcours KYC (SP3–4 — US-C-01 → 07)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('inscription en ligne → prospect créé + agence par zone + aml ok', async () => {
    if (!reachable) return;
    let prospectId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: agentId }, async () => {
      const result = await registerProspect({
        firstName: 'Awa',
        lastName: 'Diallo',
        phone: '+221771111111',
        email: 'awa@test.test',
        zone: 'Dakar',
      });
      expect(result.id).toBeTruthy();
      prospectId = result.id;
    });
    // Vérification admin APRÈS COMMIT
    const row = await getClient(prospectId);
    expect(row.status).toBe('prospect');
    expect(row.kyc).toBe('a_valider');
    expect(row.aml).toBe('ok');
    expect(row.sid).toBe(agenceId);
  });

  it('prospect sur liste de gel → aml_status gel (US-C-03)', async () => {
    if (!reachable) return;
    await admin.query(
      `INSERT INTO sanctioned_persons (source, name, document_no)
       VALUES ('manuel', 'MALI SAMBA', 'CNI-999')`
    );
    let prospectId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: agentId }, async () => {
      const result = await registerProspect({
        firstName: 'Mali',
        lastName: 'Samba',
        phone: '+221772222222',
        zone: 'Dakar',
      });
      prospectId = result.id;
    });
    const row = await getClient(prospectId);
    expect(row.aml).toBe('gel');
  });

  it('ajout de pièce avec OCR + décision valide → prospect_qualifie (US-C-02/05)', async () => {
    if (!reachable) return;
    let prospectId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: agentId }, async () => {
      const prospect = await registerProspect({
        firstName: 'Fatou',
        lastName: 'Ndiaye',
        phone: '+221773333333',
        zone: 'Dakar',
      });
      prospectId = prospect.id;
      await addClientDocument({
        clientId: prospect.id,
        documentType: 'cni',
        storageRef: 's3://kyc/cni-fatou.jpg',
        ocrData: { nom: 'NDIAYE', prenom: 'Fatou', dateNaissance: '1990-01-01' },
        validUntil: '2030-12-31',
      });
      await decideKyc({ clientId: prospect.id, decision: 'valide' });
    });
    const row = await getClient(prospectId);
    expect(row.status).toBe('prospect_qualifie');
    expect(row.kyc).toBe('valide');
    const checks = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM kyc_checks WHERE client_id = $1::uuid AND decision = 'valide'`,
      [prospectId]
    );
    expect(checks.rows[0].n).toBe(1);
    // BUG-2-001 (campagne 2) : la décision 'valide' valide aussi les pièces
    // jointes — sinon l'éligibilité crédit (pièce 'valide' exigée) reste bloquée.
    const docs = await admin.query<{ status: string }>(
      `SELECT status FROM client_documents WHERE client_id = $1::uuid`,
      [prospectId]
    );
    expect(docs.rows.length).toBeGreaterThan(0);
    expect(docs.rows.every(d => d.status === 'valide')).toBe(true);
  });

  it("pièce d'identité expirée → validation bloquée (US-C-06)", async () => {
    if (!reachable) return;
    let prospectId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: agentId }, async () => {
      const prospect = await registerProspect({
        firstName: 'Ibra',
        lastName: 'Fall',
        phone: '+221774444444',
        zone: 'Dakar',
      });
      prospectId = prospect.id;
      await addClientDocument({
        clientId: prospect.id,
        documentType: 'cni',
        storageRef: 's3://kyc/cni-ibra.jpg',
        validUntil: '2020-01-01', // expirée
      });
      await expect(decideKyc({ clientId: prospect.id, decision: 'valide' })).rejects.toThrow(
        /expirée/
      );
    });
    const row = await getClient(prospectId);
    expect(row.kyc).toBe('a_valider');
  });

  it('refus motivé → kyc_refusals tracé + audit (US-C-07)', async () => {
    if (!reachable) return;
    let prospectId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: agentId }, async () => {
      const prospect = await registerProspect({
        firstName: 'Ousmane',
        lastName: 'Ba',
        phone: '+221775555555',
        zone: 'Dakar',
      });
      prospectId = prospect.id;
      // Refus sans motif → erreur (opposable)
      await expect(decideKyc({ clientId: prospect.id, decision: 'refuse' })).rejects.toThrow(
        /motif/
      );
      await decideKyc({
        clientId: prospect.id,
        decision: 'refuse',
        motif: 'Identité incohérente avec la pièce fournie.',
      });
    });
    const row = await getClient(prospectId);
    expect(row.kyc).toBe('refuse');
    expect(row.motif).toContain('incohérente');
    const refus = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM kyc_refusals WHERE client_id = $1::uuid`,
      [prospectId]
    );
    expect(refus.rows[0].n).toBe(1);
    const audit = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log
       WHERE tenant_id = $1::uuid AND action = 'kyc.refuse'`,
      [tenantId]
    );
    expect(audit.rows[0].n).toBeGreaterThan(0);
  });

  it('conversion prospect_qualifié → client, refusée sinon (US-C-08)', async () => {
    if (!reachable) return;

    // 1. Un prospect non qualifié ne peut PAS être converti.
    let brutId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: agentId }, async () => {
      const p = await registerProspect({
        firstName: 'Modou',
        lastName: 'Gueye',
        phone: '+221776666666',
        zone: 'Dakar',
      });
      brutId = p.id;
      await expect(convertToClient(p.id)).rejects.toThrow(/prospect qualifié/);
    });
    expect((await getClient(brutId)).status).toBe('prospect');

    // 2. Un prospect_qualifié (KYC validé) est converti → statut client.
    let qualifieId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: agentId }, async () => {
      const p = await registerProspect({
        firstName: 'Sokhna',
        lastName: 'Faye',
        phone: '+221777777777',
        zone: 'Dakar',
      });
      qualifieId = p.id;
      await addClientDocument({
        clientId: p.id,
        documentType: 'cni',
        storageRef: 's3://kyc/cni-sokhna.jpg',
        validUntil: '2030-12-31',
      });
      await decideKyc({ clientId: p.id, decision: 'valide' });
      await convertToClient(p.id);
      // Déjà client → refus d'une seconde conversion.
      await expect(convertToClient(p.id)).rejects.toThrow(/déjà converti/);
    });
    const row = await getClient(qualifieId);
    expect(row.status).toBe('client');
    expect(row.kyc).toBe('valide');
    const audit = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log
       WHERE tenant_id = $1::uuid AND action = 'clients.converted' AND entity_id = $2::uuid`,
      [tenantId, qualifieId]
    );
    expect(audit.rows[0].n).toBe(1);
  });
});
