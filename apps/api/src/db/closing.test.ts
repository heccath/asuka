// Tests d'intégration Clôtures & Provisions (SP12–13 — migration 0012,
// US-O-19/20/22/23). Base locale asuka. Tenant TESTCL.
// Vérifie :
//  1. computeProvisions : lignes par catégorie (saine 1 %, sous surveillance 10 %) ;
//  2. validateProvisions : dotation comptabilisée (D 691 | C 491) + statut validee ;
//  3. adjustProvision : justification obligatoire, taux ajusté tracé ;
//  4. closePeriod : clôture mensuelle (refus si provisions non validées) ;
//  5. reopenPeriod : réouverture contrôlée (motif obligatoire) + re-clôture ;
//  6. createFixedAsset + computeDepreciation : dotation D 681 | C 283, idempotente ;
//  7. disposeFixedAsset : cession + écritures équilibrées ;
//  8. closeYear : à-nouveaux postés (journal a_nouveaux) + exercice verrouillé.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  adjustProvision,
  closePeriod,
  closeYear,
  computeDepreciation,
  computeProvisions,
  createFixedAsset,
  disposeFixedAsset,
  reopenPeriod,
  validateProvisions,
} from '../accounting/closing.js';
import { listJournal } from '../accounting/service.js';

import { requestContext } from './context.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let agenceId: string;
let comptableId: string;
let clientId: string;
let productId: string;
let contractId: string;
let scheduleId: string;

/** Comptes SYSCOHADA nécessaires (sous-ensemble du plan du seed 0006). */
const CHART = [
  ['107000', 'Report à nouveau', 1, 'passif'],
  ['108000', 'Résultat net', 1, 'passif'],
  ['231000', 'Bâtiments', 2, 'actif'],
  ['281000', 'Amortissements des immobilisations incorporelles', 2, 'actif'],
  ['283000', 'Amortissements des immobilisations corporelles', 2, 'actif'],
  ['411000', 'Clients — crédits en cours', 4, 'actif'],
  ['471000', "Comptes d'attente / transitoires", 4, 'actif'],
  ['491000', 'Dépréciation des comptes clients', 4, 'actif'],
  ['531000', 'Caisse — siège', 5, 'actif'],
  ['671000', 'Charges exceptionnelles', 6, 'charge'],
  ['681000', 'Dotations aux amortissements', 6, 'charge'],
  ['691000', 'Dotations aux provisions (créances)', 6, 'charge'],
  ['761000', 'Intérêts et produits assimilés — crédits', 7, 'produit'],
  ['771000', 'Produits exceptionnels', 7, 'produit'],
  ['781000', 'Reprises sur amortissements', 7, 'produit'],
  ['791000', 'Reprises sur provisions', 7, 'produit'],
] as const;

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

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTCL'");
  if (stale.rows[0]) {
    await cleanupTenant(stale.rows[0].id);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTCL', 'Tenant Clôtures', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone) VALUES ($1, 'agence', 'Agence A', 'Dakar') RETURNING id`,
    [tenantId]
  );
  agenceId = s.rows[0].id;
  const u = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'comptable@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, agenceId]
  );
  comptableId = u.rows[0].id;

  for (const [code, label, klass, type] of CHART) {
    await admin.query(
      `INSERT INTO chart_accounts (tenant_id, code, label, class, type, is_system)
       VALUES ($1, $2, $3, $4, $5::account_class_type, true)`,
      [tenantId, code, label, klass, type]
    );
  }

  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (tenant_id, code, name, type, status)
     VALUES ($1, 'TESTCL-CREDIT', 'Credit A', 'credit_individuel', 'actif') RETURNING id`,
    [tenantId]
  );
  productId = p.rows[0].id;
  const c = await admin.query<{ id: string }>(
    `INSERT INTO clients (tenant_id, structure_id, first_name, last_name, phone, kyc_status, status)
     VALUES ($1, $2, 'Ibrahima', 'Ndiaye', '771234599', 'valide', 'client') RETURNING id`,
    [tenantId, agenceId]
  );
  clientId = c.rows[0].id;
  const ct = await admin.query<{ id: string }>(
    `INSERT INTO contracts (tenant_id, client_id, product_id, structure_id, contract_no, type, status, amount, interest_rate, params_snapshot, issued_at, approved_by)
     VALUES ($1, $2, $3, $4, 'TESTCL-0001', 'credit', 'actif', 300000, 0.24, '{"taux":{"valeur":24}}', now(), $5) RETURNING id`,
    [tenantId, clientId, productId, agenceId, comptableId]
  );
  contractId = ct.rows[0].id;
  const sch = await admin.query<{ id: string }>(
    `INSERT INTO loan_schedules (contract_id, generated_by) VALUES ($1, $2) RETURNING id`,
    [contractId, comptableId]
  );
  scheduleId = sch.rows[0].id;
  // Échéance en retard de 10 jours (sous surveillance) + 2 à venir (saines).
  const dates = [
    new Date(Date.now() - 10 * 86400000),
    new Date(Date.now() + 20 * 86400000),
    new Date(Date.now() + 50 * 86400000),
  ];
  await admin.query(
    `INSERT INTO installments (tenant_id, schedule_id, due_date, principal, interest, fees, total, status) VALUES
     ($1, $2, $3, 100000, 6000, 0, 106000, 'impayee'),
     ($1, $2, $4, 100000, 4000, 0, 104000, 'a_venir'),
     ($1, $2, $5, 100000, 2000, 0, 102000, 'a_venir')`,
    [tenantId, scheduleId, dates[0], dates[1], dates[2]]
  );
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

async function cleanupTenant(id: string): Promise<void> {
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM asset_depreciations WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM fixed_assets WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM provisions WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM accounting_periods WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM journal_lines WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM journal_entries WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM chart_accounts WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM installments WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM loan_schedules WHERE contract_id IN
    (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM contracts WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM clients WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM product_parameters WHERE product_id IN
    (SELECT id FROM products WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM products WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM users WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM structures WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [id]);
}

describe('Clôtures & Provisions (SP12–13)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('provisions : calcul mensuel par catégorie (US-O-23)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: comptableId }, async () => {
      const res = await computeProvisions('2026-01-01', comptableId);
      const cats = new Map(res.provisions.map(p => [p.category, p]));
      expect(cats.has('saine')).toBe(true);
      expect(cats.has('sous_surveillance')).toBe(true);
      expect(cats.has('douteuse')).toBe(true);
      expect(cats.has('compromise')).toBe(true);
      // Échéance impayée il y a 10 jours → sous surveillance (10 % de 106 000).
      expect(cats.get('sous_surveillance')?.rate).toBe(0.1);
      expect(cats.get('sous_surveillance')?.base).toBe(106000);
      expect(cats.get('sous_surveillance')?.provision).toBe(10600);
      // Échéances à venir (206 000) → forfait sain 1 %.
      expect(cats.get('saine')?.rate).toBe(0.01);
      expect(cats.get('saine')?.provision).toBe(2060);
    });
  });

  it('provisions : validation avec dotation comptabilisée (US-O-23)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: comptableId }, async () => {
      await computeProvisions('2026-01-01', comptableId);
      const res = await validateProvisions('2026-01-01', comptableId);
      expect(res.validated).toBe(4);
      // Dotation postée (D 691 | C 491) pour la sous surveillance.
      const journal = await listJournal({ journal: 'operations_diverses' });
      const dotations = journal.filter(e => e.sourceType === 'dotation_provision');
      expect(dotations.length).toBeGreaterThan(0);
      // Idempotence : une deuxième validation ne duplique pas les écritures.
      const res2 = await validateProvisions('2026-01-01', comptableId);
      expect(res2.validated).toBe(4);
      const journal2 = await listJournal({ journal: 'operations_diverses' });
      expect(journal2.filter(e => e.sourceType === 'dotation_provision').length).toBe(
        dotations.length
      );
    });
  });

  it('provisions : ajustement justifié (US-O-23)', async () => {
    if (!reachable) return;
    let provisionId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: comptableId }, async () => {
      const res = await computeProvisions('2026-01-01', comptableId);
      provisionId = res.provisions.find(p => p.category === 'sous_surveillance')?.id ?? '';
      expect(provisionId).not.toBe('');
      await expect(adjustProvision(provisionId, 0.15, '', comptableId)).rejects.toThrow(
        'Justification obligatoire'
      );
      const adjusted = await adjustProvision(
        provisionId,
        0.15,
        'Client dégradé, garanties insuffisantes',
        comptableId
      );
      expect(adjusted.status).toBe('ajustee');
    });
    // Vérification hors transaction (données commitées).
    const line = await admin.query<{
      rate: string;
      provision_amount: string;
      justification: string;
    }>(`SELECT rate, provision_amount, justification FROM provisions WHERE id = $1::uuid`, [
      provisionId,
    ]);
    expect(Number(line.rows[0].rate)).toBe(0.15);
    expect(Number(line.rows[0].provision_amount)).toBe(15900);
    expect(line.rows[0].justification).toContain('garanties');
  });

  it('clôture mensuelle : refus si provisions non validées (US-O-19)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: comptableId }, async () => {
      // Janvier doit être clôturé avant février (clôture séquentielle, §6).
      await computeProvisions('2026-01-01', comptableId);
      await validateProvisions('2026-01-01', comptableId);
      const january = await closePeriod(2026, 1, comptableId);
      expect(january.status).toBe('cloturee');
      // Février : refus tant que ses provisions ne sont pas validées.
      await computeProvisions('2026-02-01', comptableId);
      await expect(closePeriod(2026, 2, comptableId)).rejects.toThrow(
        'Provisions du mois non validées'
      );
      await validateProvisions('2026-02-01', comptableId);
      const closed = await closePeriod(2026, 2, comptableId);
      expect(closed.status).toBe('cloturee');
      // Réouverture contrôlée (motif obligatoire) puis re-clôture.
      await expect(reopenPeriod(closed.id, '', comptableId)).rejects.toThrow('Motif');
      const reopened = await reopenPeriod(
        closed.id,
        "Oubli d'une écriture de régularisation",
        comptableId
      );
      expect(reopened.status).toBe('rouverte');
      const reclosed = await closePeriod(2026, 2, comptableId);
      expect(reclosed.status).toBe('cloturee');
    });
  });

  it('immobilisations : création + amortissement automatique (US-O-22)', async () => {
    if (!reachable) return;
    let assetId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: comptableId }, async () => {
      const asset = await createFixedAsset({
        name: 'Camion livraison',
        acquisitionValue: 1200000,
        acquisitionDate: '2025-01-01',
        depreciationMode: 'lineaire',
        usefulLifeMonths: 60,
        chartAccountCode: '231000',
        depreciationAccountCode: '283000',
      });
      assetId = asset.id;
      const first = await computeDepreciation('2025-01-01', comptableId);
      expect(first.count).toBe(1);
      const second = await computeDepreciation('2025-01-01', comptableId);
      expect(second.count).toBe(0);
      // Écriture D 681 | C 283 postée, idempotente (source_id stable).
      const journal = await listJournal({ journal: 'operations_diverses' });
      const dots = journal.filter(e => e.sourceType === 'amortissement');
      expect(dots.length).toBe(1);
      const journal2 = await listJournal({ journal: 'operations_diverses' });
      expect(journal2.filter(e => e.sourceType === 'amortissement').length).toBe(1);
    });
    // Vérification hors transaction (données commitées).
    const rows = await admin.query<{ amount: string; cumulative: string }>(
      `SELECT amount, cumulative FROM asset_depreciations WHERE asset_id = $1::uuid`,
      [assetId]
    );
    expect(Number(rows.rows[0].amount)).toBe(20000); // 1 200 000 / 60
    expect(Number(rows.rows[0].cumulative)).toBe(20000);
  });

  it('immobilisations : cession avec écritures équilibrées (US-O-22)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: comptableId }, async () => {
      const asset = await createFixedAsset({
        name: 'Ordinateur portable',
        acquisitionValue: 600000,
        acquisitionDate: '2025-01-01',
        depreciationMode: 'lineaire',
        usefulLifeMonths: 36,
        chartAccountCode: '231000',
        depreciationAccountCode: '283000',
      });
      await computeDepreciation('2025-01-01', comptableId); // 16 666,67
      await computeDepreciation('2025-02-01', comptableId);
      const disposed = await disposeFixedAsset(
        asset.id,
        { disposalDate: '2025-03-15', disposalValue: 500000, soldTo: 'Société X' },
        comptableId
      );
      expect(disposed.status).toBe('cede');
      const journal = await listJournal({ journal: 'operations_diverses' });
      const cessions = journal.filter(e => e.sourceType === 'cession_immobilisation');
      expect(cessions.length).toBe(1);
      // Équilibre de la pièce : somme débit = somme crédit.
      const lines = cessions[0].lines;
      const debit = lines.reduce((s, l) => s + Number(l.debit), 0);
      const credit = lines.reduce((s, l) => s + Number(l.credit), 0);
      expect(Math.abs(debit - credit)).toBeLessThan(0.01);
    });
  });

  it('clôture annuelle : à-nouveaux + exercice verrouillé (US-O-20)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: comptableId }, async () => {
      // Provisions validées pour tous les mois, puis clôture mensuelle 1 → 12.
      for (let m = 1; m <= 12; m++) {
        const period = `2026-${String(m).padStart(2, '0')}-01`;
        await computeProvisions(period, comptableId);
        await validateProvisions(period, comptableId);
        await closePeriod(2026, m, comptableId);
      }
      const res = await closeYear(2026, comptableId);
      expect(res.status).toBe('verrouillee');
      // Pièce d'à-nouveaux au journal a_nouveaux.
      const journal = await listJournal({ journal: 'a_nouveaux' });
      const closures = journal.filter(e => e.sourceType === 'cloture_annuelle');
      expect(closures.length).toBe(1);
      const debit = closures[0].lines.reduce((s, l) => s + Number(l.debit), 0);
      const credit = closures[0].lines.reduce((s, l) => s + Number(l.credit), 0);
      expect(Math.abs(debit - credit)).toBeLessThan(0.01);
    });
    // Vérification hors transaction : exercice suivant ouvert.
    const next = await admin.query<{ status: string }>(
      `SELECT status FROM accounting_periods WHERE tenant_id = $1::uuid AND year = 2027 AND month = 1`,
      [tenantId]
    );
    expect(next.rows[0]?.status).toBe('ouverte');
  });
});
