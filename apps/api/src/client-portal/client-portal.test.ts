// Tests d'intégration — espace client (P6/E6, migration 0023) :
//   1. requestOtp : crée un OTP client_login (et reste muet pour un inconnu) ;
//   2. verifyOtp : refuse un mauvais code, délivre un jeton cid au bon code ;
//   3. portfolio : renvoie le portefeuille via app_client_portfolio.
//
// ⚠️ Opérateur UNIQUE (ADR-007) : plus de tenant. Le client est rattaché à
// une STRUCTURE, qui est le seul périmètre de scopage qui subsiste.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashOtpCode } from '../auth/otp.js';
import { createStructureRow, operatorId, resetBusinessData } from '../db/operator-fixtures.js';

import { ClientPortalService } from './client-portal.controller.js';
import { verifyClientToken } from './client-tokens.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';

let admin: Client;
let reachable = true;

let structureId: string;
let clientId: string;
const PHONE = '+221770000006';

const service = new ClientPortalService();

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL, options: '-c timezone=UTC' });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);

  structureId = await createStructureRow(admin, 'Siège CP', 'siege');
  const c = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, last_name, phone, status)
     VALUES ($1, 'Diop', $2, 'client') RETURNING id`,
    [structureId, PHONE]
  );
  clientId = c.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
  } finally {
    await admin.end();
  }
});

describe('espace client (E6)', () => {
  it.skipIf(!reachable)(
    'requestOtp émet un OTP client_login et reste muet pour un inconnu',
    async () => {
      await service.requestOtp(PHONE);
      const otp = await admin.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM client_otps WHERE client_id = $1::uuid AND purpose = 'client_login'`,
        [clientId]
      );
      expect(otp.rows[0].n).toBeGreaterThan(0);

      // Anti-énumération : même réponse pour un téléphone inconnu, aucune erreur.
      await expect(service.requestOtp('+22199999999')).resolves.toEqual({ expiresIn: 300 });
    }
  );

  it.skipIf(!reachable)(
    'verifyOtp refuse un mauvais code puis délivre un jeton client',
    async () => {
      await admin.query(
        `INSERT INTO client_otps (client_id, purpose, code_hash, expires_at)
       VALUES ($1::uuid, 'client_login', $2, now() + interval '5 minutes')`,
        [clientId, hashOtpCode('000000')]
      );
      await expect(service.verifyOtp(PHONE, '999999')).rejects.toThrow(/Code incorrect/);

      const result = await service.verifyOtp(PHONE, '000000');
      expect(typeof result.token).toBe('string');
      const payload = await verifyClientToken(result.token);
      expect(payload?.cid).toBe(clientId);
    }
  );

  it.skipIf(!reachable)('portfolio renvoie contrats/échéances/épargne du client', async () => {
    const portfolio = (await service.portfolio(clientId)) as {
      client: { id: string };
      contracts: unknown[];
      installments: unknown[];
      savings: unknown[];
    };
    expect(portfolio.client.id).toBe(clientId);
    expect(Array.isArray(portfolio.contracts)).toBe(true);
    expect(Array.isArray(portfolio.installments)).toBe(true);
    expect(Array.isArray(portfolio.savings)).toBe(true);
  });
});
