// Tests d'intégration — espace client (P6/E6, migration 0023) :
//   1. requestOtp : crée un OTP client_login (et reste muet pour un inconnu) ;
//   2. verifyOtp : refuse un mauvais code, délivre un jeton cid au bon code ;
//   3. portfolio : renvoie le portefeuille via app_client_portfolio.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashOtpCode } from '../auth/otp.js';

import { ClientPortalService } from './client-portal.controller.js';
import { verifyClientToken } from './client-tokens.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';

let admin: Client;
let reachable = true;

let tenantId: string;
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
  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTCP', 'Tenant Client Portal', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'siege', 'Siège CP') RETURNING id`,
    [tenantId]
  );
  structureId = s.rows[0].id;
  const c = await admin.query<{ id: string }>(
    `INSERT INTO clients (tenant_id, structure_id, last_name, phone, status)
     VALUES ($1, $2, 'Diop', $3, 'client') RETURNING id`,
    [tenantId, structureId, PHONE]
  );
  clientId = c.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query(`DELETE FROM client_otps WHERE client_id = $1::uuid`, [clientId]);
    await admin.query(`DELETE FROM clients WHERE id = $1::uuid`, [clientId]);
    await admin.query(`DELETE FROM structures WHERE id = $1::uuid`, [structureId]);
    await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [tenantId]);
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
