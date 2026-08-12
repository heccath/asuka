/* eslint-disable no-console */
// Recette multi-opérateurs (SP20-T2 — planning.md §4.4).
// -----------------------------------------------------------------------------
// Simule un SECOND opérateur de bout en bout sur la base locale, puis facture
// les deux opérateurs (1er = tenant DEMO existant, 2e = RECIT2 créé ici) :
//
//   1. super admin plateforme de recette (créé si absent) ;
//   2. createTenant → tenant RECIT2 'essai' + structure siège + 8 profils
//      + produits MCI/EPN/TON + admin + 10 étapes wizard (US-P-01/04/05/06) ;
//   3. wizard 10/10 « fait » puis activation (essai → actif, US-P-09/11) ;
//   4. simulation d'activité sur la période courante : caisse ouverte,
//      transactions (encaissements), notifications SMS livrées ;
//   5. facturation réelle (US-P-19 → 21) : generateInvoice sur le mois courant
//      pour RECIT2 (consommation) et DEMO (abonnement seul), paiement partiel
//      puis solde pour RECIT2 ;
//   6. rapport de recette : tenants, statuts, activité, factures, règlements.
//
// Effet de bord documenté : la facture émise pour le tenant DEMO (abonnement
// seul, mois courant) PERSISTE après le run (l'idempotence par période évite
// les doublons aux runs suivants) ; `--cleanup` ne supprime que RECIT2.
//
// Usage (depuis apps/api) :
//   yarn recette:multi            # exécution complète
//   yarn recette:multi --cleanup  # supprime le tenant RECIT2 en fin de run
// Les données du tenant RECIT2 sont REPLAYABLES : purge + recréation à chaque
// run (le code 'RECIT2' est unique).
import { Client, Pool } from 'pg';

import { hashPassword } from '../auth/password.js';
import { payInvoice, generateInvoice, listInvoices, getConsumption } from '../billing/service.js';
import { requestContext } from '../db/context.js';
import { createTenant, updateTenantStatus, wizardUpsert } from '../platform/onboarding.js';
import { supervision, tenantHealth } from '../platform/supervision.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

const WIZARD_STEPS = [
  'identite_localisation',
  'devises_langues',
  'structure_organisationnelle',
  'profils_roles',
  'catalogue_produits',
  'parametres_financiers',
  'integrations',
  'branding',
  'utilisateurs_initiaux',
  'import_donnees',
];

const now = new Date();
const CURRENT_PERIOD = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

let admin: Client;
let appPool: Pool;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Exécute fn dans une transaction « middleware » (compte plateforme sans tenant). */
async function asPlatform(userId: string, fn: () => Promise<void>): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_user($1)', [userId]);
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

/** Exécute fn dans une transaction scopée au tenant (pattern middleware HTTP). */
async function asTenant(
  ctx: { tenantId: string; structureId: string; userId: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
  await client.query('SELECT app_set_current_structure($1)', [ctx.structureId]);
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
  await admin.query(`DELETE FROM support_sessions WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM billing_payments WHERE invoice_id IN (SELECT id FROM billing_invoices WHERE tenant_id = $1::uuid)`, [id]);
  await admin.query(`DELETE FROM billing_line_items WHERE invoice_id IN (SELECT id FROM billing_invoices WHERE tenant_id = $1::uuid)`, [id]);
  await admin.query(`DELETE FROM billing_invoices WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM notification_deliveries WHERE notification_id IN (SELECT id FROM notifications WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM notifications WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM cash_operations WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM cash_registers WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM clients WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM user_roles ur USING users u WHERE ur.user_id = u.id AND u.tenant_id = $1::uuid`,
    [id]
  );
  await admin.query(`DELETE FROM users WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM role_permissions rp USING roles r WHERE rp.role_id = r.id AND r.tenant_id = $1::uuid`,
    [id]
  );
  await admin.query(`DELETE FROM roles WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM products WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM tenant_wizard_steps WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM tenant_feature_flags WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM structures WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [id]);
}

function line(title: string): void {
  console.log(`\n${'─'.repeat(72)}\n${title}\n${'─'.repeat(72)}`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  const cleanup = process.argv.includes('--cleanup');

  admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  appPool = new Pool({ connectionString: APP_URL, max: 2 });

  try {
    // ---- 1. Super admin plateforme de recette (idempotent) ----------------
    const pf = await admin.query<{ id: string }>(
      `SELECT id FROM users WHERE email = 'recit-pf@test.test'`
    );
    let superAdminId: string;
    if (pf.rows[0]) {
      superAdminId = pf.rows[0].id;
      console.log('👤 Super admin plateforme existant (recit-pf@test.test).');
    } else {
      const created = await admin.query<{ id: string }>(
        `INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status)
         VALUES (NULL, NULL, 'plateforme', 'recit-pf@test.test', '+221700000099', $1, 'actif')
         RETURNING id`,
        [await hashPassword('Asuka2026!Recette')]
      );
      superAdminId = created.rows[0].id;
      const role = await admin.query<{ id: string }>(
        `SELECT id FROM roles WHERE tenant_id IS NULL AND code = 'super_admin' LIMIT 1`
      );
      await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
        superAdminId,
        role.rows[0].id,
      ]);
      console.log('👤 Super admin plateforme créé (recit-pf@test.test).');
    }

    // ---- 2. Purge + création du 2ᵉ opérateur ------------------------------
    const stale = await admin.query<{ id: string }>(
      `SELECT id FROM tenants WHERE code = 'RECIT2'`
    );
    if (stale.rows[0]) {
      await cleanupTenant(stale.rows[0].id);
      console.log('🧹 Tenant RECIT2 précédent purgé (rejouable).');
    }

    line('2ᵉ OPÉRATEUR — création complète (US-P-01/04/05/06)');
    let created!: Awaited<ReturnType<typeof createTenant>>;
    await asPlatform(superAdminId, async () => {
      created = await createTenant(superAdminId, {
        code: 'RECIT2',
        name: 'IMF Recette Multi-Opérateurs',
        country: 'SN',
        currency: 'XOF',
        adminEmail: 'admin-rec2@test.test',
        adminPassword: process.env.RECIT_ADMIN_PASSWORD ?? 'Asuka2026!Rec2',
        config: { billing: { subscription: 250000, sms: 25, transaction: 15 } },
      });
    });
    console.log(`✅ tenant ${created.code} créé : ${created.tenant_id}`);
    console.log(`   structure siège : ${created.structure_id} · admin : ${created.admin_user_id}`);
    console.log(`   ${created.roles} profils clonés · ${created.products} produits standards`);

    // ---- 3. Wizard 10/10 puis activation (US-P-09/11) ----------------------
    line('2ᵉ OPÉRATEUR — wizard 10/10 puis activation (US-P-09/11)');
    await asPlatform(superAdminId, async () => {
      for (const step of WIZARD_STEPS) {
        await wizardUpsert(superAdminId, created.tenant_id, step, 'fait', {
          completed_by: 'recette',
        });
      }
      const w = await updateTenantStatus(superAdminId, created.tenant_id, 'actif');
      console.log(`✅ wizard 10/10 fait — statut : ${(w as { status: string }).status}`);
    });

    // ---- 4. Simulation d'activité (période courante) -----------------------
    line('2ᵉ OPÉRATEUR — activité simulée (période courante)');
    const structureId = created.structure_id;
    const operatorId = created.admin_user_id;

    // Client de démonstration (statut 'client' pour que le KPI supervision le
    // compte — les prospects ne remontent pas dans le rapport de recette).
    const client = await admin.query<{ id: string }>(
      `INSERT INTO clients (tenant_id, structure_id, type, first_name, last_name, phone, status)
       VALUES ($1, $2, 'personne_physique', 'Aminata', 'Recette', '+221771112233', 'client')
       RETURNING id`,
      [created.tenant_id, structureId]
    );
    const clientId = client.rows[0].id;

    // Caisse principale ouverte.
    const register = await admin.query<{ id: string }>(
      `INSERT INTO cash_registers (tenant_id, structure_id, type, name, status)
       VALUES ($1, $2, 'principale', 'Caisse principale', 'ouverte')
       RETURNING id`,
      [created.tenant_id, structureId]
    );
    const registerId = register.rows[0].id;

    // Transactions : 120 encaissements d'échéances dans le mois courant.
    // (cash_operations n'a pas de structure_id — la structure vient du register.)
    const opDate = now.toISOString().slice(0, 10);
    for (let i = 0; i < 120; i++) {
      await admin.query(
        `INSERT INTO cash_operations
           (tenant_id, register_id, operation_date, type, category, amount, client_id, status, created_by)
         VALUES ($1, $2, $3, 'encaissement', 'echeance', 15000, $4, 'validee', $5)`,
        [created.tenant_id, registerId, opDate, clientId, operatorId]
      );
    }

    // Notifications SMS livrées (la consommation compte notification_deliveries).
    const smsTemplate = await admin.query<{ id: string }>(
      `SELECT id FROM notification_templates WHERE tenant_id = $1 AND code = 'relance_echeance_j3' LIMIT 1`,
      [created.tenant_id]
    );
    const tplId = smsTemplate.rows[0]?.id ?? null;
    for (let i = 0; i < 60; i++) {
      const notif = await admin.query<{ id: string }>(
        `INSERT INTO notifications (tenant_id, template_id, recipient_type, recipient_id, context)
         VALUES ($1, $2, 'client', $3, $4) RETURNING id`,
        [created.tenant_id, tplId, clientId, { montant: 15000 }]
      );
      await admin.query(
        `INSERT INTO notification_deliveries (notification_id, channel, delivered_at, cost)
         VALUES ($1, 'sms', now(), 25)`,
        [notif.rows[0].id]
      );
    }
    console.log(`✅ 1 client · 1 caisse ouverte · 120 transactions · 60 SMS livrés (mois courant).`);

    // ---- 5. Facturation réelle (US-P-19 → 21) ------------------------------
    line(`FACTURATION — période ${CURRENT_PERIOD}`);

    // Facture du 2ᵉ opérateur : abonnement + SMS + transactions.
    let invoice2!: Awaited<ReturnType<typeof generateInvoice>>;
    await asTenant(
      { tenantId: created.tenant_id, structureId, userId: operatorId },
      async () => {
        const consumption = await getConsumption(CURRENT_PERIOD);
        console.log(`📊 Consommation RECIT2 : ${consumption.sms.qty} SMS · ${consumption.transactions.reduce((s, t) => s + t.qty, 0)} transactions`);
        invoice2 = await generateInvoice(operatorId, CURRENT_PERIOD);
      }
    );
    console.log(`📄 Facture RECIT2 : ${invoice2.amount} F · ${invoice2.lines.length} lignes · statut ${invoice2.status}`);

    // Paiement partiel puis solde (US-P-21).
    let afterPartial!: Awaited<ReturnType<typeof payInvoice>>;
    await asTenant(
      { tenantId: created.tenant_id, structureId, userId: operatorId },
      async () => {
        afterPartial = await payInvoice(operatorId, invoice2.id, {
          amount: 150000,
          method: 'mobile_money',
          reference: `RECIT2-${Date.now()}`,
        });
      }
    );
    console.log(`💳 Paiement partiel 150 000 F → ${afterPartial.status} (solde ${afterPartial.balance})`);
    let afterFull!: Awaited<ReturnType<typeof payInvoice>>;
    const balance = afterPartial.balance;
    await asTenant(
      { tenantId: created.tenant_id, structureId, userId: operatorId },
      async () => {
        afterFull = await payInvoice(operatorId, invoice2.id, {
          amount: balance,
          method: 'virement',
        });
      }
    );
    console.log(`💳 Solde ${balance} F → ${afterFull.status}`);

    // Facture du 1ᵉʳ opérateur (tenant DEMO existant — abonnement seul).
    const demo = await admin.query<{ id: string; structureId: string; userId: string }>(
      `SELECT t.id,
              (SELECT s.id FROM structures s WHERE s.tenant_id = t.id LIMIT 1) AS "structureId",
              (SELECT u.id FROM users u WHERE u.tenant_id = t.id AND u.deleted_at IS NULL LIMIT 1) AS "userId"
       FROM tenants t WHERE t.code = 'DEMO'`
    );
    if (demo.rows[0]) {
      let invoice1!: Awaited<ReturnType<typeof generateInvoice>>;
      await asTenant(
        {
          tenantId: demo.rows[0].id,
          structureId: demo.rows[0].structureId,
          userId: demo.rows[0].userId,
        },
        async () => {
          invoice1 = await generateInvoice(demo.rows[0].userId, CURRENT_PERIOD);
        }
      );
      console.log(`📄 Facture DEMO : ${invoice1.amount} F · ${invoice1.lines.length} lignes · statut ${invoice1.status}`);
    }

    // ---- 6. Rapport de recette --------------------------------------------
    line('RAPPORT DE RECETTE — 2 opérateurs');
    const sv = await supervision(superAdminId);
    const recit2 = sv.find(t => t.code === 'RECIT2');
    const demoRow = sv.find(t => t.code === 'DEMO');
    console.table(
      [
        {
          opérateur: recit2?.code,
          statut: recit2?.status,
          wizard: `${recit2?.wizard_done ?? 0}/${recit2?.wizard_total ?? 0}`,
          users: recit2?.users,
          contrats: recit2?.contracts_actifs,
          clients: recit2?.clients,
          impayé: recit2?.impaye_facturation,
        },
        {
          opérateur: demoRow?.code,
          statut: demoRow?.status,
          wizard: `${demoRow?.wizard_done ?? 0}/${demoRow?.wizard_total ?? 0}`,
          users: demoRow?.users,
          contrats: demoRow?.contracts_actifs,
          clients: demoRow?.clients,
          impayé: demoRow?.impaye_facturation,
        },
      ].filter(r => r.opérateur)
    );

    const health = await tenantHealth(superAdminId, created.tenant_id);
    console.log(`🩺 Santé RECIT2 : ${health.nb_utilisateurs_actifs} utilisateurs actifs · ${health.sync_en_attente} sync en attente · ${health.evenements_audit_7j} événements audit 7j`);

    const allInvoices = await listInvoicesFrom(created.tenant_id, structureId, operatorId);
    console.log(`\n📋 Factures RECIT2 (mois courant) :`);
    for (const inv of allInvoices) {
      console.log(`   ${inv.period} · ${inv.amount} F · payé ${inv.amountPaid} F · ${inv.status}`);
    }

    // ---- 7. Cleanup optionnel ---------------------------------------------
    if (cleanup) {
      await cleanupTenant(created.tenant_id);
      console.log('\n🧹 --cleanup : tenant RECIT2 supprimé.');
    } else {
      console.log('\nℹ️  Tenant RECIT2 conservé (data inspectable). Rejouable : relancer le script.');
    }
  } finally {
    await admin.end();
    await appPool.end();
  }
}

/** Liste les factures d'un tenant via une transaction scopée. */
async function listInvoicesFrom(
  tenantId: string,
  structureId: string,
  userId: string
): Promise<Awaited<ReturnType<typeof listInvoices>>> {
  let out!: Awaited<ReturnType<typeof listInvoices>>;
  await asTenant({ tenantId, structureId, userId }, async () => {
    out = await listInvoices();
  });
  return out;
}

main().catch(err => {
  console.error('\n✗ Recette échouée :', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
