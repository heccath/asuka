// Tests d'intégration — règles métier persistées (D7), base réelle.
//   1. refus sans permission (parametrage.configurer) : écriture → 403, lecture OK ;
//   2. validation par clé : valeurs mal formées refusées (400) ;
//   3. valeur par défaut quand aucune règle active ;
//   4. portée : agence > produit > globale ;
//   5. plage de validité et statut (brouillon / inactif ignorés) ;
//   6. historique en ajout seul, suppression logique, doublon → 409.
import type { Request } from 'express';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import {
  assignRole,
  createStructureRow,
  createTestRole,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import { ruleDefinition } from './catalog.js';
import { RulesController } from './rules.controller.js';
import { getRuleValue, resolveRule, type RuleView } from './rules.service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let structureId: string;
let agenceId: string;
let configId: string;
let lectureId: string;
let productId: string;

const controller = new RulesController();

function req(userId: string): Request {
  return { auth: { sub: userId } } as unknown as Request;
}

async function asRequest<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [structureId]);
  await client.query('SELECT app_set_current_user($1)', [userId]);
  try {
    const result = await requestContext.run(client, fn);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

const asConfig = <T>(fn: () => Promise<T>): Promise<T> => asRequest(configId, fn);

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' });

  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await admin.query(`DELETE FROM products WHERE code = 'RL-PROD'`);

  structureId = await createStructureRow(admin, 'Siège Règles', 'siege');
  agenceId = await createStructureRow(admin, 'Agence Règles', 'agence', structureId);
  configId = await createUser(admin, 'regles-config@test.test', 'hash', structureId);
  lectureId = await createUser(admin, 'regles-lecture@test.test', 'hash', structureId);

  const roleCfg = await createTestRole(admin, 'rules_config', 'Configurateur', {
    permissions: [
      { module: 'parametrage', action: 'lire' },
      { module: 'parametrage', action: 'configurer' },
    ],
  });
  await assignRole(admin, configId, roleCfg);
  const roleLec = await createTestRole(admin, 'rules_lecteur', 'Lecteur', {
    permissions: [{ module: 'parametrage', action: 'lire' }],
  });
  await assignRole(admin, lectureId, roleLec);

  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('RL-PROD', 'Produit règles', 'credit_individuel', 'actif') RETURNING id`
  );
  productId = p.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
    await admin.query(`DELETE FROM products WHERE code = 'RL-PROD'`);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

const PLAFOND = { montant: 100000, devise: 'XOF' };

describe('règles métier (D7)', () => {
  it.skipIf(!reachable)(
    'refuse l’écriture sans parametrage.configurer (403), lecture OK',
    async () => {
      await expect(
        asRequest(lectureId, () =>
          controller.create(req(lectureId), { key: 'caisse.plafond_operation', value: PLAFOND })
        )
      ).rejects.toThrow(/Permission parametrage.configurer requise/);

      const list = (await asRequest(lectureId, () => controller.list(req(lectureId)))) as {
        rules: RuleView[];
      };
      expect(Array.isArray(list.rules)).toBe(true);
      const cat = (await asRequest(lectureId, () => controller.catalog(req(lectureId)))) as {
        catalog: { key: string }[];
      };
      expect(cat.catalog.map(c => c.key)).toEqual(
        expect.arrayContaining([
          'caisse.plafond_operation',
          'epargne.plafond_retrait',
          'recouvrement.escalade',
          'credit.seuils_delegation',
          'credit.reechelonnements_max',
        ])
      );
    }
  );

  it.skipIf(!reachable)('valide la valeur selon la clé', async () => {
    const cases: [string, unknown, RegExp][] = [
      ['caisse.plafond_operation', { montant: -5 }, /strictement positif/],
      ['caisse.plafond_operation', { montant: 10, devise: 'xof' }, /devise/],
      ['caisse.plafond_operation', { montant: 10, autre: 1 }, /inconnu/],
      ['epargne.plafond_retrait', { parOperation: null, journalier: null }, /au moins un plafond/],
      ['epargne.plafond_retrait', { parOperation: 500, journalier: 100 }, /ne peut dépasser/],
      ['recouvrement.escalade', { etapes: [] }, /au moins une étape/],
      ['recouvrement.escalade', { etapes: [{ jour: 31, action: 'sms' }] }, /entre 1 et 30/],
      ['recouvrement.escalade', { etapes: [{ jour: 3, action: 'pigeon' }] }, /action inconnue/],
      [
        'recouvrement.escalade',
        {
          etapes: [
            { jour: 3, action: 'sms' },
            { jour: 3, action: 'appel' },
          ],
        },
        /deux fois/,
      ],
      [
        'credit.seuils_delegation',
        {
          paliers: [
            { jusqua: 500, role: 'a' },
            { jusqua: 400, role: 'b' },
            { jusqua: null, role: 'c' },
          ],
        },
        /croissants/,
      ],
      ['credit.seuils_delegation', { paliers: [{ jusqua: 500, role: 'a' }] }, /dernier palier/],
      ['credit.reechelonnements_max', { max: 1.5 }, /entier/],
      ['credit.reechelonnements_max', { max: 11 }, /entier/],
      ['cle.inconnue', { x: 1 }, /Clé de règle inconnue/],
    ];
    for (const [key, value, re] of cases) {
      await expect(
        asConfig(() => controller.create(req(configId), { key, value })),
        `${key} ${JSON.stringify(value)}`
      ).rejects.toThrow(re);
    }
  });

  it.skipIf(!reachable)('rend la valeur par défaut sans règle active', async () => {
    const v = await asConfig(() => getRuleValue('caisse.plafond_operation'));
    expect(v).toEqual(ruleDefinition('caisse.plafond_operation').defaultValue);
    const r = await asConfig(() => resolveRule('credit.reechelonnements_max'));
    expect(r.source).toBe('defaut');
    expect(r.value).toEqual({ max: 1 });
  });

  it.skipIf(!reachable)(
    'un brouillon n’est pas appliqué ; l’activation le rend effectif',
    async () => {
      const created = (await asConfig(() =>
        controller.create(req(configId), {
          key: 'caisse.plafond_operation',
          value: PLAFOND,
          reason: 'Plafond initial',
        })
      )) as { rule: RuleView };
      expect(created.rule.status).toBe('brouillon');
      expect(created.rule.version).toBe(1);
      expect((await asConfig(() => getRuleValue('caisse.plafond_operation'))).montant).toBe(250000);

      const activated = (await asConfig(() =>
        controller.activate(req(configId), created.rule.id, { reason: 'Validé par la DG' })
      )) as { rule: RuleView };
      expect(activated.rule.status).toBe('actif');
      expect(await asConfig(() => getRuleValue('caisse.plafond_operation'))).toEqual(PLAFOND);
    }
  );

  it.skipIf(!reachable)('refuse un doublon clé + portée (409)', async () => {
    await expect(
      asConfig(() =>
        controller.create(req(configId), { key: 'caisse.plafond_operation', value: PLAFOND })
      )
    ).rejects.toThrow(/existe déjà/);
  });

  it.skipIf(!reachable)(
    'portée : l’agence prime sur le produit, qui prime sur le global',
    async () => {
      // Retrait d'épargne : global 1 000 000 / produit 300 000 / agence 50 000.
      const mk = async (scopeType: string, scopeId: string | null, parOperation: number) =>
        (
          (await asConfig(() =>
            controller.create(req(configId), {
              key: 'epargne.plafond_retrait',
              scopeType,
              scopeId,
              status: 'actif',
              value: { parOperation, journalier: null },
            })
          )) as { rule: RuleView }
        ).rule;
      await mk('global', null, 1000000);
      await mk('produit', productId, 300000);
      const ag = await mk('agence', agenceId, 50000);

      const get = (scope: { productId?: string; structureId?: string }) =>
        asConfig(() => resolveRule('epargne.plafond_retrait', scope));
      expect((await get({})).value.parOperation).toBe(1000000);
      expect((await get({ productId })).value.parOperation).toBe(300000);
      const full = await get({ productId, structureId: agenceId });
      expect(full.value.parOperation).toBe(50000);
      expect(full.source).toBe('agence');
      expect(full.ruleId).toBe(ag.id);
      // Une autre agence retombe sur le produit.
      expect((await get({ productId, structureId: structureId })).value.parOperation).toBe(300000);
    }
  );

  it.skipIf(!reachable)('refuse une portée non prévue ou une cible inconnue', async () => {
    await expect(
      asConfig(() =>
        controller.create(req(configId), {
          key: 'caisse.plafond_operation',
          scopeType: 'produit',
          scopeId: productId,
          value: PLAFOND,
        })
      )
    ).rejects.toThrow(/n’accepte pas la portée/);
    await expect(
      asConfig(() =>
        controller.create(req(configId), {
          key: 'credit.reechelonnements_max',
          scopeType: 'produit',
          scopeId: '00000000-0000-4000-8000-000000000000',
          value: { max: 2 },
        })
      )
    ).rejects.toThrow(/Produit cible introuvable/);
  });

  it.skipIf(!reachable)('plage de validité : hors plage, la règle est ignorée', async () => {
    const created = (await asConfig(() =>
      controller.create(req(configId), {
        key: 'credit.reechelonnements_max',
        value: { max: 3 },
        status: 'actif',
        validFrom: '2999-01-01',
      })
    )) as { rule: RuleView };
    expect((await asConfig(() => getRuleValue('credit.reechelonnements_max'))).max).toBe(1);

    // Plage inversée refusée ; plage couvrant aujourd'hui acceptée.
    await expect(
      asConfig(() =>
        controller.update(req(configId), created.rule.id, {
          validFrom: '2030-02-01',
          validTo: '2030-01-01',
        })
      )
    ).rejects.toThrow(/précède/);
    await asConfig(() =>
      controller.update(req(configId), created.rule.id, {
        validFrom: '2000-01-01',
        validTo: '2999-12-31',
        reason: 'Applicable dès maintenant',
      })
    );
    expect((await asConfig(() => getRuleValue('credit.reechelonnements_max'))).max).toBe(3);

    await asConfig(() => controller.deactivate(req(configId), created.rule.id, {}));
    expect((await asConfig(() => getRuleValue('credit.reechelonnements_max'))).max).toBe(1);
  });

  it.skipIf(!reachable)(
    'historique : une ligne par changement, ajout seul, survit à la suppression',
    async () => {
      const list = (await asConfig(() =>
        controller.list(req(configId), 'credit.reechelonnements_max')
      )) as { rules: RuleView[] };
      const rule = list.rules[0];
      const hist = (await asConfig(() => controller.history(req(configId), rule.id))) as {
        history: { version: number; action: string; reason: string | null; changedBy: string }[];
      };
      expect(hist.history.map(h => h.action)).toEqual([
        'desactivation',
        'modification',
        'creation',
      ]);
      expect(hist.history.map(h => h.version)).toEqual([3, 2, 1]);
      expect(hist.history[1].reason).toBe('Applicable dès maintenant');
      expect(hist.history[1].changedBy).toBe(configId);

      // Ajout seul : le rôle applicatif ne peut ni modifier ni supprimer l'historique.
      await expect(
        admin.query(`UPDATE business_rule_history SET reason = 'x' WHERE rule_id = $1`, [rule.id])
      ).rejects.toThrow(/ajout seul/);

      await asConfig(() => controller.remove(req(configId), rule.id, 'Règle obsolète'));
      await expect(asConfig(() => controller.get(req(configId), rule.id))).rejects.toThrow(
        /introuvable/
      );
      const after = (await asConfig(() => controller.history(req(configId), rule.id))) as {
        history: { action: string }[];
      };
      expect(after.history[0].action).toBe('suppression');
      // Une fois supprimée, la clé/portée peut être recréée.
      await asConfig(() =>
        controller.create(req(configId), { key: 'credit.reechelonnements_max', value: { max: 2 } })
      );
    }
  );

  it.skipIf(!reachable)('trace l’audit des écritures', async () => {
    const r = await admin.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit_log WHERE action LIKE 'rules.%'`
    );
    expect(Number(r.rows[0].n)).toBeGreaterThanOrEqual(5);
  });
});
