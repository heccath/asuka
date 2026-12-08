// Tests d'intégration — structures & agences (Phases S1/S2) :
//   1. listStructures : structures visibles (RLS structure + sous-arbre) ;
//   2. createStructure : création tracée + retour ;
//   3. updateStructure : modification ;
//   4. setStructureStatus : fermeture exige un motif, réouverture ;
//   5. structureInScope : le DG (siège, racine) peut consulter une agence ;
//      un membre d'une agence ne peut pas se placer sur une autre branche ;
//   6. attachMember : transfert d'un utilisateur vers une agence.
//
// ⚠️ Opérateur UNIQUE (ADR-007) : plus de tenant. Le périmètre est désormais
// la STRUCTURE et son sous-arbre — c'est ce que ces tests vérifient.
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

import {
  attachMember,
  createStructure,
  listStructures,
  setStructureStatus,
  structureInScope,
  updateStructure,
} from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let siegeId: string;
let dgId: string;
let agentId: string;
let agenceId: string;

/** Contexte applicatif : transaction + structure + utilisateur (plus de tenant). */
async function asRequest(
  ctx: { structureId: string; userId: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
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

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)

  // Purge des données métier (audit_log est en écriture seule — 0006).
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);

  siegeId = await createStructureRow(admin, 'Siège Structures', 'siege', undefined, 'Dakar');

  dgId = await createUser(admin, 'dg-st@test.test', await hashPassword('Asuka2026!StDg'), siegeId);
  agentId = await createUser(
    admin,
    'agent-st@test.test',
    await hashPassword('Asuka2026!StAgent'),
    siegeId
  );

  // Code `jrole_*` (convention des rôles de test) : dg_structures a été
  // supprimé en phase 4 (DEC-P4-roles) — réutiliser son ancien code créerait
  // un conflit avec l'invariant du seed 0012 qui vérifie son absence.
  const roleId_ = await createTestRole(admin, 'jrole_structures_dg', 'Directeur général', {
    permissions: [
      { module: 'parametrage', action: 'lire' },
      { module: 'parametrage', action: 'configurer' },
    ],
  });
  await assignRole(admin, dgId, roleId_);
  await assignRole(admin, agentId, roleId_);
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

describe('structures & agences (S1/S2)', () => {
  it.skipIf(!reachable)('liste les structures visibles depuis le siège', async () => {
    let rows!: Awaited<ReturnType<typeof listStructures>>;
    await asRequest({ structureId: siegeId, userId: dgId }, async () => {
      rows = await listStructures();
    });
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows[0].name).toBe('Siège Structures');
  });

  it.skipIf(!reachable)('crée une agence (tracée)', async () => {
    let created!: Awaited<ReturnType<typeof createStructure>>;
    await asRequest({ structureId: siegeId, userId: dgId }, async () => {
      created = await createStructure({
        name: 'Agence Thiès TESTST',
        type: 'agence',
        zone: 'Thiès',
        parentId: siegeId,
      });
    });
    agenceId = created.id;
    expect(created.name).toBe('Agence Thiès TESTST');
    expect(created.active).toBe(true);
  });

  it.skipIf(!reachable)(
    'rattache une agence sans parent explicite à la structure courante',
    async () => {
      let created!: Awaited<ReturnType<typeof createStructure>>;
      await asRequest({ structureId: siegeId, userId: dgId }, async () => {
        created = await createStructure({
          name: 'Agence auto TESTST',
          type: 'agence',
          zone: 'Rufisque',
        });
      });
      expect(created.parentId).toBe(siegeId);
    }
  );

  it.skipIf(!reachable)('refuse le transfert vers une structure hors périmètre', async () => {
    // Agence orpheline (parent null) : hors de l'arbre visible du siège.
    await admin.query(
      `INSERT INTO structures (type, name, parent_id) VALUES ('agence', 'Agence hors arbre', NULL)`
    );
    const orphan = await admin.query<{ id: string }>(
      `SELECT id FROM structures WHERE name = 'Agence hors arbre'`
    );
    await expect(
      asRequest({ structureId: siegeId, userId: dgId }, async () => {
        await attachMember(orphan.rows[0].id, agentId);
      })
    ).rejects.toThrow(/hors de votre périmètre/);
  });

  it.skipIf(!reachable)('un chef d’agence ne voit que son agence (S5.3)', async () => {
    const chef = await admin.query<{ id: string }>(
      `INSERT INTO users (structure_id, level, email, password_hash, status)
       VALUES ($1, 'operateur', 'chef-st@test.test', $2, 'actif') RETURNING id`,
      [agenceId, await hashPassword('Asuka2026!StChef')]
    );
    let rows!: Awaited<ReturnType<typeof listStructures>>;
    await asRequest({ structureId: agenceId, userId: chef.rows[0].id }, async () => {
      rows = await listStructures();
    });
    // Le sous-arbre de l'agence — le siège (parent) reste invisible.
    expect(rows.map(r => r.id)).toEqual([agenceId]);
  });

  it.skipIf(!reachable)('modifie une agence', async () => {
    let updated!: Awaited<ReturnType<typeof updateStructure>>;
    await asRequest({ structureId: siegeId, userId: dgId }, async () => {
      updated = await updateStructure(agenceId, { zone: 'Thiès Sud' });
    });
    expect(updated.zone).toBe('Thiès Sud');
  });

  it.skipIf(!reachable)('fermeture exige un motif, puis réouverture', async () => {
    await expect(
      asRequest({ structureId: siegeId, userId: dgId }, async () => {
        await setStructureStatus(agenceId, 'fermee');
      })
    ).rejects.toThrow(/motif est requis/);

    await asRequest({ structureId: siegeId, userId: dgId }, async () => {
      const closed = await setStructureStatus(agenceId, 'fermee', 'Fusion avec Dakar.');
      expect(closed.active).toBe(false);
    });
    await asRequest({ structureId: siegeId, userId: dgId }, async () => {
      const reopened = await setStructureStatus(agenceId, 'actif');
      expect(reopened.active).toBe(true);
    });
  });

  it.skipIf(!reachable)(
    'le DG (siège) peut consulter une agence ; un membre ne sort pas de sa branche',
    async () => {
      await asRequest({ structureId: siegeId, userId: dgId }, async () => {
        expect(await structureInScope(agenceId)).toBe(true);
      });
      // L'agent rattaché à l'agence ne peut pas se placer sur le siège (hors sous-arbre).
      await asRequest({ structureId: agenceId, userId: agentId }, async () => {
        expect(await structureInScope(siegeId)).toBe(false);
      });
    }
  );

  it.skipIf(!reachable)('rattache un utilisateur à une agence (transfert)', async () => {
    await asRequest({ structureId: siegeId, userId: dgId }, async () => {
      await attachMember(agenceId, agentId);
    });
    const row = await admin.query<{ structure_id: string }>(
      `SELECT structure_id FROM users WHERE id = $1`,
      [agentId]
    );
    expect(row.rows[0].structure_id).toBe(agenceId);
  });
});
