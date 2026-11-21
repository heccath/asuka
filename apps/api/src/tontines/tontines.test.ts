// Tests d'intégration — tontines (D4) : cycle complet de bout en bout, refus des
// cas interdits, équilibre comptable et solde de caisse.
import type { Request } from 'express';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashPassword } from '../auth/password.js';
import { requestContext } from '../db/context.js';
import {
  assignRole,
  createStructureRow,
  createTestRole,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import * as svc from './service.js';
import { TontinesController } from './tontines.controller.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let structureId: string;
let agentId: string;
let lectorId: string;
let registerId: string;
let closedRegisterId: string;
const clients: string[] = [];
let blockedClient: string;
let frozenClient: string;

const controller = new TontinesController();
const req = (userId: string): Request => ({ auth: { sub: userId } }) as unknown as Request;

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

const as = <T>(fn: () => Promise<T>): Promise<T> => asRequest(agentId, fn);

async function insertClient(n: string, kyc: string, aml = 'ok'): Promise<string> {
  const r = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, last_name, first_name, phone, status, kyc_status, aml_status)
     VALUES ($1, 'Tontinier', $2::text, '77 900 00 ' || $2::text, 'client', $3::kyc_status, $4::aml_status) RETURNING id`,
    [structureId, n, kyc, aml]
  );
  return r.rows[0].id;
}

/** Solde net (débit − crédit) d'un compte sur les écritures tontine. */
async function accountNet(code: string, sources?: string[]): Promise<number> {
  const r = await admin.query<{ net: string }>(
    `SELECT COALESCE(SUM(l.debit - l.credit), 0) AS net
       FROM journal_lines l
       JOIN journal_entries e ON e.id = l.entry_id
       JOIN chart_accounts a ON a.id = l.account_id
      WHERE a.code = $1 AND ($2::text[] IS NULL OR e.source_type = ANY($2))`,
    [code, sources ?? null]
  );
  return Number(r.rows[0].net);
}

async function expectBalanced(): Promise<void> {
  const r = await admin.query<{ d: string; c: string; n: string }>(
    `SELECT COALESCE(SUM(l.debit),0) AS d, COALESCE(SUM(l.credit),0) AS c, COUNT(DISTINCT e.id) AS n
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
      WHERE e.source_type IN ('tontine_contribution', 'tontine_levy')`
  );
  expect(Number(r.rows[0].n)).toBeGreaterThan(0);
  expect(Number(r.rows[0].d)).toBe(Number(r.rows[0].c));
  const unbalanced = await admin.query(
    `SELECT e.id FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id
      WHERE e.source_type IN ('tontine_contribution', 'tontine_levy')
      GROUP BY e.id HAVING SUM(l.debit) <> SUM(l.credit)`
  );
  expect(unbalanced.rows).toHaveLength(0);
}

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

  structureId = await createStructureRow(admin, 'Siège Tontines', 'siege');
  agentId = await createUser(
    admin,
    'agent-ton@test.test',
    await hashPassword('Asuka2026!TonAgent'),
    structureId
  );
  lectorId = await createUser(
    admin,
    'lecteur-ton@test.test',
    await hashPassword('Asuka2026!TonLect'),
    structureId
  );
  const roleAgent = await createTestRole(admin, 'agent_tontines', 'Agent tontines', {
    permissions: [
      { module: 'tontines', action: 'lire' },
      { module: 'tontines', action: 'creer' },
      { module: 'tontines', action: 'executer' },
    ],
  });
  await assignRole(admin, agentId, roleAgent);
  const roleLect = await createTestRole(admin, 'lecteur_tontines', 'Lecteur tontines', {
    permissions: [{ module: 'tontines', action: 'lire' }],
  });
  await assignRole(admin, lectorId, roleLect);

  for (let i = 1; i <= 6; i += 1) clients.push(await insertClient(String(i), 'valide'));
  blockedClient = await insertClient('7', 'a_valider');
  frozenClient = await insertClient('8', 'valide', 'gel');

  const reg = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (structure_id, type, name, status, op_cap)
     VALUES ($1, 'principale', 'Caisse tontines', 'ouverte', 0) RETURNING id`,
    [structureId]
  );
  registerId = reg.rows[0].id;
  const reg2 = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (structure_id, type, name, status, op_cap)
     VALUES ($1, 'agence', 'Caisse fermée', 'fermee', 0) RETURNING id`,
    [structureId]
  );
  closedRegisterId = reg2.rows[0].id;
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

const today = new Date().toISOString().slice(0, 10);

describe('tontines (D4)', () => {
  let tontineId: string;
  const memberIds: string[] = [];

  it.skipIf(!reachable)('constitution : permissions et validations', async () => {
    await expect(
      asRequest(lectorId, () => controller.create(req(lectorId), { name: 'X', contribution: 1 }))
    ).rejects.toThrow(/tontines.creer/);
    await expect(as(() => svc.createTontine({ name: '', contribution: 1000 }))).rejects.toThrow(
      /name est requis/
    );
    await expect(as(() => svc.createTontine({ name: 'X', contribution: -5 }))).rejects.toThrow(
      /montant positif/
    );
    const created = await as(() =>
      svc.createTontine({
        name: 'Tontine du marché',
        contribution: 10000,
        cycleLength: 3,
        periodicity: 'mensuelle',
      })
    );
    tontineId = created.id;
  });

  it.skipIf(!reachable)('membres : KYC valide, non gelé, unique, rang unique', async () => {
    await expect(as(() => svc.addMember(tontineId, blockedClient))).rejects.toThrow(/KYC/);
    await expect(as(() => svc.addMember(tontineId, frozenClient))).rejects.toThrow(/gelé/);
    for (let i = 0; i < 3; i += 1) {
      const m = await as(() => svc.addMember(tontineId, clients[i]));
      expect(m.rotationOrder).toBe(i + 1);
      memberIds.push(m.id);
    }
    await expect(as(() => svc.addMember(tontineId, clients[0]))).rejects.toThrow(/déjà membre/);
    await expect(as(() => svc.addMember(tontineId, clients[3]))).rejects.toThrow(
      /Effectif complet/
    );
  });

  it.skipIf(!reachable)('sessions : planifiées une seule fois', async () => {
    const plan = await as(() => svc.planSessions(tontineId, today));
    expect(plan.sessions).toBe(3);
    await expect(as(() => svc.planSessions(tontineId, today))).rejects.toThrow(/déjà planifiées/);
  });

  it.skipIf(!reachable)('cotisation : refus caisse fermée, caisse absente, doublon', async () => {
    const base = { tontineId, memberId: memberIds[0], userId: agentId };
    await expect(as(() => svc.contribute({ ...base, registerId: undefined }))).rejects.toThrow(
      /registerId/
    );
    await expect(
      as(() => svc.contribute({ ...base, registerId: closedRegisterId }))
    ).rejects.toThrow(/Caisse fermée/);
    const c = await as(() => svc.contribute({ ...base, registerId }));
    expect(c.amount).toBe(10000);
    expect(c.late).toBe(false);
    await expect(as(() => svc.contribute({ ...base, registerId }))).rejects.toThrow(/déjà cotisé/);
  });

  it.skipIf(!reachable)('levée refusée tant que des cotisations manquent', async () => {
    await expect(
      as(() => svc.levy({ tontineId, sessionNo: 1, registerId, userId: agentId }))
    ).rejects.toThrow(/cotisation\(s\) manquante/);
    await expect(
      as(() => svc.levy({ tontineId, sessionNo: 2, registerId, userId: agentId }))
    ).rejects.toThrow(/précédentes/);
  });

  it.skipIf(!reachable)('défaut tracé : motif requis, puis levée avec pot réduit', async () => {
    await as(() =>
      svc.contribute({ tontineId, memberId: memberIds[1], userId: agentId, registerId })
    );
    await expect(
      as(() =>
        svc.recordDefault({
          tontineId,
          sessionNo: 1,
          memberId: memberIds[2],
          reason: ' ',
          userId: agentId,
        })
      )
    ).rejects.toThrow(/motif/);
    await as(() =>
      svc.recordDefault({
        tontineId,
        sessionNo: 1,
        memberId: memberIds[2],
        reason: 'Absent, promet de régulariser',
        userId: agentId,
      })
    );
    await expect(
      as(() =>
        svc.levy({ tontineId, sessionNo: 1, registerId, userId: agentId, winnerId: memberIds[1] })
      )
    ).rejects.toThrow(/ordre de rotation/);
    const l = await as(() => svc.levy({ tontineId, sessionNo: 1, registerId, userId: agentId }));
    expect(l.pot).toBe(20000);
    expect(l.winnerId).toBe(memberIds[0]);
    await expect(
      as(() => svc.levy({ tontineId, sessionNo: 1, registerId, userId: agentId }))
    ).rejects.toThrow(/déjà levée/);
    await expect(
      as(() =>
        svc.contribute({
          tontineId,
          memberId: memberIds[2],
          userId: agentId,
          registerId,
          sessionNo: 1,
        })
      )
    ).rejects.toThrow(/déjà levée/);
  });

  it.skipIf(!reachable)('clôture refusée tant que des sessions ne sont pas levées', async () => {
    await expect(as(() => svc.closeCycle(tontineId))).rejects.toThrow(/non levée/);
  });

  it.skipIf(!reachable)(
    'cycle complet : sessions 2 et 3, clôture, équilibre et caisse',
    async () => {
      for (const sessionNo of [2, 3]) {
        for (const memberId of memberIds) {
          await as(() =>
            svc.contribute({ tontineId, memberId, userId: agentId, registerId, sessionNo })
          );
        }
        const l = await as(() => svc.levy({ tontineId, sessionNo, registerId, userId: agentId }));
        expect(l.pot).toBe(30000);
        expect(l.winnerId).toBe(memberIds[sessionNo - 1]);
      }
      const closed = await as(() => svc.closeCycle(tontineId));
      expect(closed.status).toBe('cloture');
      await expect(as(() => svc.closeCycle(tontineId))).rejects.toThrow(/clôturée/);
      await expect(
        as(() => svc.contribute({ tontineId, memberId: memberIds[0], userId: agentId, registerId }))
      ).rejects.toThrow(/clôturée/);

      // Encaissé : 2 + 3 + 3 cotisations = 80 000 ; décaissé : 20 000 + 30 000 + 30 000.
      const cash = await admin.query<{ enc: string; dec: string }>(
        `SELECT COALESCE(SUM(amount) FILTER (WHERE type='encaissement'),0) AS enc,
              COALESCE(SUM(amount) FILTER (WHERE type='decaissement'),0) AS dec
         FROM cash_operations WHERE register_id = $1 AND category = 'tontine'`,
        [registerId]
      );
      expect(Number(cash.rows[0].enc)).toBe(80000);
      expect(Number(cash.rows[0].dec)).toBe(80000);
      await expectBalanced();
      // Dette envers les tontiniers soldée, caisse neutre.
      expect(await accountNet('418000')).toBe(0);
      expect(await accountNet('531000', ['tontine_contribution', 'tontine_levy'])).toBe(0);

      const detail = (await as(() => svc.getTontineDetail(tontineId))) as {
        members: unknown[];
        sessions: Array<{ status: string }>;
        contributions: Array<{ status: string }>;
      };
      expect(detail.members).toHaveLength(3);
      expect(detail.sessions.every(s => s.status === 'cloturee')).toBe(true);
      expect(detail.contributions.filter(c => c.status === 'defaut')).toHaveLength(1);
    }
  );

  it.skipIf(!reachable)('retard : pénalité encaissée en produit, écriture équilibrée', async () => {
    const t = await as(() =>
      svc.createTontine({
        name: 'Tontine en retard',
        contribution: 5000,
        cycleLength: 2,
        penaltyAmount: 500,
      })
    );
    const m1 = await as(() => svc.addMember(t.id, clients[3]));
    await as(() => svc.addMember(t.id, clients[4]));
    await as(() => svc.planSessions(t.id, '2020-01-01'));
    const c = await as(() =>
      svc.contribute({ tontineId: t.id, memberId: m1.id, userId: agentId, registerId })
    );
    expect(c.late).toBe(true);
    expect(c.penalty).toBe(500);
    expect(c.amount).toBe(5500);
    expect(await accountNet('763000')).toBe(-500);
    await expectBalanced();
  });

  it.skipIf(!reachable)('GET détail inconnu → 404, lecteur sans écriture', async () => {
    await expect(
      asRequest(lectorId, () =>
        controller.detail(req(lectorId), '00000000-0000-0000-0000-000000000000')
      )
    ).rejects.toThrow(/introuvable/);
    await expect(
      asRequest(lectorId, () =>
        controller.contribute(req(lectorId), tontineId, { memberId: 'x', registerId })
      )
    ).rejects.toThrow(/tontines.executer/);
  });
});
