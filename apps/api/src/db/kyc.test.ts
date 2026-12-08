// Tests d'intégration du parcours Clients & KYC (SP3–4 — migration 0008).
// S'exécutent sur la base locale asuka (comme access.test.ts / access2.test.ts).
// Scénario : agence (zone), agent KYC, prospects.
// Vérifie :
//  1. registerProspect : création prospect + aml_status (gel si sanctioned_persons) ;
//  2. addClientDocument : pièce attachée (OCR conservé) ;
//  3. decideKyc 'valide' → prospect_qualifie, kyc_checks tracé ;
//  4. decideKyc 'refuse' → motif obligatoire, kyc_refusals tracé, audit ;
//  5. pièce expirée → blocage de la validation (US-C-06).
//
// ⚠️ Opérateur UNIQUE (ADR-007) : plus de tenant. `audit_log` n'a plus de
// `tenant_id` (migration 0053) — les vérifications d'audit se font sur
// `action` + `entity_id`.
//
// NB : le client `admin` (postgres) est une connexion séparée — il ne voit que
// les données COMMITées. Les vérifications admin sont donc faites APRÈS la
// transaction (asRequest), jamais dans la transaction.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  addClientDocument,
  classifyAmlStatus,
  convertToClient,
  decideKyc,
  listProspects,
  registerProspect,
} from '../kyc/service.js';

import { requestContext } from './context.js';
import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from './operator-fixtures.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let agenceId: string;
let agentId: string;

/** Contexte applicatif : transaction + structure + utilisateur (plus de tenant). */
async function asRequest(
  ctx: { structureId?: string; userId?: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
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

  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);

  agenceId = await createStructureRow(admin, 'Agence KYC', 'agence', undefined, 'Dakar');
  agentId = await createUser(admin, 'agentk@test.test', 'hash', agenceId);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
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
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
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
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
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
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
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
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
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

  it('addClientDocument : contrôle de type et de taille du fichier (phase 7, fin-B6)', async () => {
    if (!reachable) return;
    let prospectId = '';
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const prospect = await registerProspect({
        firstName: 'Mariam',
        lastName: 'Sow',
        phone: '+221774440005',
        zone: 'Dakar',
      });
      prospectId = prospect.id;
      await expect(
        addClientDocument({
          clientId: prospectId,
          documentType: 'cni',
          storageRef: 's3://kyc/cni-mariam.exe',
          mimeType: 'application/x-msdownload',
          sizeBytes: 1000,
        })
      ).rejects.toMatchObject({ code: 'unsupported_media_type' });
      await expect(
        addClientDocument({
          clientId: prospectId,
          documentType: 'cni',
          storageRef: 's3://kyc/cni-mariam.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 10 * 1024 * 1024,
        })
      ).rejects.toMatchObject({ code: 'payload_too_large' });
      const ok = await addClientDocument({
        clientId: prospectId,
        documentType: 'cni',
        storageRef: 's3://kyc/cni-mariam.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 500_000,
      });
      expect(ok.id).toBeTruthy();
    });
    const doc = await admin.query<{ mime_type: string; size_bytes: number }>(
      `SELECT mime_type, size_bytes FROM client_documents WHERE client_id = $1::uuid`,
      [prospectId]
    );
    expect(doc.rows[0].mime_type).toBe('image/jpeg');
    expect(doc.rows[0].size_bytes).toBe(500_000);
  });

  it('refus motivé → kyc_refusals tracé + audit (US-C-07)', async () => {
    if (!reachable) return;
    let prospectId = '';
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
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
       WHERE action = 'kyc.refuse' AND entity_id = $1::uuid`,
      [prospectId]
    );
    expect(audit.rows[0].n).toBeGreaterThan(0);
  });

  it('conversion prospect_qualifié → client, refusée sinon (US-C-08)', async () => {
    if (!reachable) return;

    // 1. Un prospect non qualifié ne peut PAS être converti.
    let brutId = '';
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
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
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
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
       WHERE action = 'clients.converted' AND entity_id = $1::uuid`,
      [qualifieId]
    );
    expect(audit.rows[0].n).toBe(1);
  });

  it('C-03 : un dossier sous gel des avoirs ne peut ni être validé ni converti', async () => {
    if (!reachable) return;
    await admin.query(
      `INSERT INTO sanctioned_persons (source, name, document_no)
       VALUES ('manuel', 'GELE AUDIT', 'CNI-GEL-1')`
    );
    let id = '';
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const p = await registerProspect({
        firstName: 'Gele',
        lastName: 'Audit',
        phone: '+221774440001',
        zone: 'Dakar',
      });
      id = p.id;
      await addClientDocument({
        clientId: p.id,
        documentType: 'cni',
        storageRef: 's3://kyc/cni-gele.jpg',
        validUntil: '2030-12-31',
      });
    });
    expect((await getClient(id)).aml).toBe('gel');

    // La validation est refusée par la règle de gel (409, code aml_gel).
    await expect(
      asRequest({ structureId: agenceId, userId: agentId }, async () => {
        await decideKyc({ clientId: id, decision: 'valide' });
      })
    ).rejects.toMatchObject({ status: 409, code: 'aml_gel' });
    expect((await getClient(id)).kyc).toBe('a_valider');

    // Même contournement par la conversion directe : refusé.
    await expect(
      asRequest({ structureId: agenceId, userId: agentId }, async () => {
        await convertToClient(id);
      })
    ).rejects.toMatchObject({ code: 'aml_gel' });

    // Un refus motivé reste possible, et l'historique porte le VRAI statut LCB-FT (C-04).
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      await decideKyc({ clientId: id, decision: 'refuse', motif: 'Personne sous gel des avoirs.' });
    });
    const check = await admin.query<{ aml: string }>(
      `SELECT aml_status::text AS aml FROM kyc_checks WHERE client_id = $1::uuid ORDER BY decision_at DESC LIMIT 1`,
      [id]
    );
    expect(check.rows[0].aml).toBe('gel');
  });

  it('C-03 : une personne ajoutée aux sanctions APRÈS l’inscription est bloquée à la décision', async () => {
    if (!reachable) return;
    let id = '';
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const p = await registerProspect({
        firstName: 'Tardif',
        lastName: 'Sanction',
        phone: '+221774440002',
        zone: 'Dakar',
      });
      id = p.id;
    });
    expect((await getClient(id)).aml).toBe('ok');
    await admin.query(
      `INSERT INTO sanctioned_persons (source, name, document_no)
       VALUES ('manuel', 'TARDIF SANCTION', 'CNI-GEL-2')`
    );
    await expect(
      asRequest({ structureId: agenceId, userId: agentId }, async () => {
        await decideKyc({ clientId: id, decision: 'valide' });
      })
    ).rejects.toMatchObject({ code: 'aml_gel' });
  });

  it('C-04 : l’historique KYC enregistre le statut LCB-FT réel (pas un « ok » fixe)', async () => {
    if (!reachable) return;
    await admin.query(
      `UPDATE sanctioned_persons SET name = name || ' (purgé)' WHERE name = 'TARDIF SANCTION'`
    );
    let id = '';
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const p = await registerProspect({
        firstName: 'Vigilance',
        lastName: 'Renforcee',
        phone: '+221774440003',
        zone: 'Dakar',
      });
      id = p.id;
      await addClientDocument({
        clientId: p.id,
        documentType: 'cni',
        storageRef: 's3://kyc/cni-vig.jpg',
        validUntil: '2030-12-31',
      });
    });
    await admin.query(`UPDATE clients SET aml_status = 'vigilance_renforcee' WHERE id = $1::uuid`, [
      id,
    ]);
    // Phase 6 (CONF-LCB01-05) : vigilance renforcée bloque la validation sans
    // confirmation explicite de la revue renforcée.
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      await expect(decideKyc({ clientId: id, decision: 'valide' })).rejects.toMatchObject({
        code: 'enhanced_review_required',
      });
    });
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      await decideKyc({ clientId: id, decision: 'valide', enhancedReviewConfirmed: true });
    });
    const check = await admin.query<{ aml: string }>(
      `SELECT aml_status::text AS aml FROM kyc_checks WHERE client_id = $1::uuid ORDER BY decision_at DESC LIMIT 1`,
      [id]
    );
    expect(check.rows[0].aml).toBe('vigilance_renforcee');
  });

  it('classifyAmlStatus : classification LCB-FT manuelle tracée (phase 6)', async () => {
    if (!reachable) return;
    let id = '';
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const p = await registerProspect({
        firstName: 'Classif',
        lastName: 'Manuelle',
        phone: '+221774440004',
        zone: 'Dakar',
      });
      id = p.id;
    });
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      await classifyAmlStatus({ clientId: id, status: 'ppe', motif: 'Mandat électif.' });
    });
    expect((await getClient(id)).aml).toBe('ppe');
    const audit = await admin.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE entity_id = $1::uuid AND action = 'kyc.aml_classified.ppe'`,
      [id]
    );
    expect(audit.rows.length).toBeGreaterThan(0);
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      await expect(classifyAmlStatus({ clientId: id, status: 'ppe', motif: '' })).rejects.toThrow(
        /motif/
      );
    });
  });

  it('listProspects : limit borne réellement le nombre de lignes renvoyées (phase 9, fin-F3)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      for (const phone of ['+221774440010', '+221774440011', '+221774440012']) {
        await registerProspect({ firstName: 'Pagin', lastName: 'Ation', phone, zone: 'Dakar' });
      }
      const capped = await listProspects({ limit: 2 });
      expect(capped.length).toBe(2);
      const full = await listProspects();
      expect(full.length).toBeGreaterThanOrEqual(3);
    });
  });
});
