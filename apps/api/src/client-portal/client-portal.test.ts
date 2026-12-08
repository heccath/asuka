// Tests d'intégration — espace client (P6/E6, migration 0023) :
//   1. requestOtp : crée un OTP client_login (et reste muet pour un inconnu) ;
//   2. verifyOtp : refuse un mauvais code, délivre un jeton cid au bon code ;
//   3. portfolio : renvoie le portefeuille via app_client_portfolio ;
//   4. durcissement (migration 0065, plan-conformite.md) : verrou de tentatives
//      par client et par fenêtre (V-01), plafond de demandes de code, unicité
//      du téléphone (V-02), sessions révocables (V-03), OTP via CSPRNG (V-04).
//
// ⚠️ Opérateur UNIQUE (ADR-007) : plus de tenant. Le client est rattaché à
// une STRUCTURE, qui est le seul périmètre de scopage qui subsiste.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { generateOtpCode, hashOtpCode, setOtpSender } from '../auth/otp.js';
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

  it.skipIf(!reachable)(
    'catalogue : ne renvoie que les produits actifs souscriptibles en ligne (phase 7)',
    async () => {
      await admin.query(`DELETE FROM products WHERE code LIKE 'TESTCPCAT-%'`);
      await admin.query(
        `INSERT INTO products (code, name, type, status, souscription_en_ligne) VALUES
         ('TESTCPCAT-ONLINE', 'Crédit en ligne', 'credit_individuel', 'actif', true),
         ('TESTCPCAT-OFFLINE', 'Crédit guichet', 'credit_individuel', 'actif', false),
         ('TESTCPCAT-INACTIVE', 'Crédit archivé', 'credit_individuel', 'archive', true)`
      );
      const catalogue = (await service.catalogue()) as { code: string }[];
      const codes = catalogue.map(p => p.code);
      expect(codes).toContain('TESTCPCAT-ONLINE');
      expect(codes).not.toContain('TESTCPCAT-OFFLINE');
      expect(codes).not.toContain('TESTCPCAT-INACTIVE');
    }
  );

  it.skipIf(!reachable)(
    'applyForCredit : dépôt de demande par le client lui-même, rattaché à son propre dossier (phase 7, fin-B4)',
    async () => {
      await admin.query(`DELETE FROM products WHERE code = 'TESTCP-SELFSERVICE'`);
      const p = await admin.query<{ id: string }>(
        `INSERT INTO products (code, name, type, status, souscription_en_ligne)
         VALUES ('TESTCP-SELFSERVICE', 'Crédit self-service', 'credit_individuel', 'actif', true)
         RETURNING id`
      );
      const productId = p.rows[0].id;
      await admin.query(
        `INSERT INTO product_parameters (product_id, key, value) VALUES
         ($1, 'montant_min', '{"v":50000}'),
         ($1, 'montant_max', '{"v":2000000}'),
         ($1, 'duree_min', '{"v":1}'),
         ($1, 'duree_max', '{"v":24}'),
         ($1, 'taux', '{"mode":"degressif","valeur":20}'),
         ($1, 'echeances', '{"frequence":"mensuel","amortissement":"constant"}')`,
        [productId]
      );
      const selfServiceClient = await admin
        .query<{ id: string }>(
          `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
           VALUES ($1, 'SelfService', 'Client', '+221770000099', 'valide', 'client') RETURNING id`,
          [structureId]
        )
        .then(r => r.rows[0].id);
      await admin.query(
        `INSERT INTO client_documents (client_id, document_type, status, storage_ref, valid_until)
         VALUES ($1, 'piece_identite', 'valide', 's3://test/selfservice.png', now() + interval '1 year')`,
        [selfServiceClient]
      );
      const result = await service.applyForCredit(selfServiceClient, {
        productId,
        amount: 300_000,
        duration: 6,
        consentVersion: 'v1',
      });
      expect(result.status).toBe('soumise');
      const row = await admin.query<{ client_id: string }>(
        `SELECT client_id FROM loan_applications WHERE id = $1`,
        [result.id]
      );
      expect(row.rows[0].client_id).toBe(selfServiceClient);

      // Phase 7 (fin-B5) : la demande en instruction apparaît dans le
      // portefeuille self-service, pas seulement une fois devenue contrat.
      const portfolio = (await service.portfolio(selfServiceClient)) as {
        applications: { id: string; status: string }[];
      };
      expect(portfolio.applications.some(a => a.id === result.id && a.status === 'soumise')).toBe(
        true
      );

      // Doublon : une seconde demande sur le même produit est refusée.
      await expect(
        service.applyForCredit(selfServiceClient, {
          productId,
          amount: 100_000,
          duration: 6,
          consentVersion: 'v1',
        })
      ).rejects.toThrow(/doublon/);
    }
  );

  it.skipIf(!reachable)(
    'uploadDocument : dépôt de pièce par le client, type/taille contrôlés (phase 7, fin-B6)',
    async () => {
      await expect(
        service.uploadDocument(clientId, {
          documentType: 'cni',
          storageRef: 's3://kyc/cp-virus.exe',
          mimeType: 'application/x-msdownload',
          sizeBytes: 1000,
        })
      ).rejects.toMatchObject({ code: 'unsupported_media_type' });
      const result = await service.uploadDocument(clientId, {
        documentType: 'cni',
        storageRef: 's3://kyc/cp-cni.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 400_000,
        validUntil: '2030-12-31',
      });
      expect(result.id).toBeTruthy();
      const doc = await admin.query<{ client_id: string; mime_type: string }>(
        `SELECT client_id, mime_type FROM client_documents WHERE id = $1`,
        [result.id]
      );
      expect(doc.rows[0].client_id).toBe(clientId);
      expect(doc.rows[0].mime_type).toBe('image/jpeg');
    }
  );

  it.skipIf(!reachable)(
    'updateProfile : nom/e-mail modifiables librement, sans OTP (phase 7, fin-B8)',
    async () => {
      const newId = await admin
        .query<{ id: string }>(
          `INSERT INTO clients (structure_id, first_name, last_name, phone, email, kyc_status, status)
           VALUES ($1, 'Avant', 'Nom', '+221770003001', 'avant@test.test', 'valide', 'client') RETURNING id`,
          [structureId]
        )
        .then(r => r.rows[0].id);
      await service.updateProfile(newId, { firstName: 'Après', email: 'apres@test.test' });
      const row = await admin.query<{ first_name: string; last_name: string; email: string }>(
        `SELECT first_name, last_name, email FROM clients WHERE id = $1`,
        [newId]
      );
      expect(row.rows[0].first_name).toBe('Après');
      expect(row.rows[0].last_name).toBe('Nom'); // non transmis : inchangé
      expect(row.rows[0].email).toBe('apres@test.test');
    }
  );

  it.skipIf(!reachable)(
    'requestPhoneChange/confirmPhoneChange : le nouveau numéro exige son propre code (phase 7, fin-B8)',
    async () => {
      const newId = await admin
        .query<{ id: string }>(
          `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
           VALUES ($1, 'Tel', 'Change', '+221770003002', 'valide', 'client') RETURNING id`,
          [structureId]
        )
        .then(r => r.rows[0].id);
      await service.requestPhoneChange(newId, '+221770003003');
      const otp = await admin.query<{ code_hash: string }>(
        `SELECT code_hash FROM client_otps WHERE client_id = $1 AND purpose = 'phone_change' AND target = '+221770003003'
         ORDER BY created_at DESC LIMIT 1`,
        [newId]
      );
      expect(otp.rowCount).toBe(1);

      // Mauvais code → refusé, numéro inchangé.
      await expect(
        service.confirmPhoneChange(newId, '+221770003003', '000000')
      ).rejects.toMatchObject({ code: 'otp_invalid' });

      // Code correct, fixé en base pour le test (comme les autres tests OTP de ce fichier).
      await admin.query(
        `UPDATE client_otps SET code_hash = $1 WHERE client_id = $2 AND purpose = 'phone_change' AND target = '+221770003003'`,
        [hashOtpCode('123456'), newId]
      );
      await service.confirmPhoneChange(newId, '+221770003003', '123456');
      const row = await admin.query<{ phone: string }>(`SELECT phone FROM clients WHERE id = $1`, [
        newId,
      ]);
      expect(row.rows[0].phone).toBe('+221770003003');
    }
  );

  it.skipIf(!reachable)(
    'requestPhoneChange : refuse un numéro déjà utilisé par un autre client',
    async () => {
      const [idA, idB] = await Promise.all([
        admin
          .query<{ id: string }>(
            `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
             VALUES ($1, 'A', 'Phone', '+221770003004', 'valide', 'client') RETURNING id`,
            [structureId]
          )
          .then(r => r.rows[0].id),
        admin
          .query<{ id: string }>(
            `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
             VALUES ($1, 'B', 'Phone', '+221770003005', 'valide', 'client') RETURNING id`,
            [structureId]
          )
          .then(r => r.rows[0].id),
      ]);
      await expect(service.requestPhoneChange(idA, '+221770003005')).rejects.toMatchObject({
        status: 409,
      });
      expect(idB).toBeTruthy();
    }
  );

  it.skipIf(!reachable)('portfolio renvoie contrats/échéances/épargne du client', async () => {
    const portfolio = (await service.portfolio(clientId)) as {
      client: { id: string };
      applications: unknown[];
      contracts: unknown[];
      installments: unknown[];
      savings: unknown[];
    };
    expect(portfolio.client.id).toBe(clientId);
    expect(Array.isArray(portfolio.applications)).toBe(true);
    expect(Array.isArray(portfolio.contracts)).toBe(true);
    expect(Array.isArray(portfolio.installments)).toBe(true);
    expect(Array.isArray(portfolio.savings)).toBe(true);
  });

  it.skipIf(!reachable)(
    'exportData : export RGPD renvoie profil, consentements, pièces, historique KYC et portefeuille (phase 6)',
    async () => {
      await admin.query(
        `INSERT INTO client_consents (client_id, purpose, legal_basis, version)
         VALUES ($1, 'collecte_donnees', 'consentement', 'v1')`,
        [clientId]
      );
      const exported = (await service.exportData(clientId)) as {
        profile: { id: string; lastName: string };
        consents: { purpose: string }[];
        documents: unknown[];
        kycHistory: unknown[];
        portfolio: { client: { id: string } };
      };
      expect(exported.profile.id).toBe(clientId);
      expect(exported.profile.lastName).toBe('Diop');
      expect(exported.consents.length).toBeGreaterThan(0);
      expect(exported.consents[0].purpose).toBe('collecte_donnees');
      expect(Array.isArray(exported.documents)).toBe(true);
      expect(Array.isArray(exported.kycHistory)).toBe(true);
      expect(exported.portfolio.client.id).toBe(clientId);
    }
  );

  it.skipIf(!reachable)(
    'portfolio : capitalOutstanding est le capital restant dû, pas le montant initial (DEC-A14, migration 0102)',
    async () => {
      // `resetBusinessData` préserve les référentiels (`products`) : nettoyage
      // idempotent explicite pour que ce test soit rejouable (même patron que
      // db/repayments.test.ts).
      await admin.query(
        `DELETE FROM installments WHERE schedule_id IN (
           SELECT s.id FROM loan_schedules s JOIN contracts c ON c.id = s.contract_id
           WHERE c.contract_no = 'TESTCP-0001')`
      );
      await admin.query(
        `DELETE FROM loan_schedules WHERE contract_id IN (
           SELECT id FROM contracts WHERE contract_no = 'TESTCP-0001')`
      );
      await admin.query(`DELETE FROM contracts WHERE contract_no = 'TESTCP-0001'`);
      await admin.query(`DELETE FROM products WHERE code = 'TESTCP-CREDIT'`);
      const p = await admin.query<{ id: string }>(
        `INSERT INTO products (code, name, type, status) VALUES ('TESTCP-CREDIT', 'Credit CP', 'credit_individuel', 'actif') RETURNING id`
      );
      const ct = await admin.query<{ id: string }>(
        `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, status, amount, interest_rate, issued_at)
         VALUES ($1, $2, $3, 'TESTCP-0001', 'credit', 'actif', 500000, 0.24, now()) RETURNING id`,
        [clientId, p.rows[0].id, structureId]
      );
      const sch = await admin.query<{ id: string }>(
        `INSERT INTO loan_schedules (contract_id) VALUES ($1) RETURNING id`,
        [ct.rows[0].id]
      );
      // Échéancier (500 000 F de capital au total) : la 1ʳᵉ échéance
      // (200 000 F de capital) est intégralement réglée ; la 2ᵉ (300 000 F de
      // capital / 6 000 F d'intérêts) ne reçoit que 100 000 F — l'anomalie A14
      // constatait que « Encours de crédit » affichait toujours le montant
      // initial (500 000) après un remboursement. Intérêts d'abord sur la 2ᵉ :
      // 6 000 F d'intérêts couverts, puis 94 000 F de capital, donc
      // 300 000 − 94 000 = 206 000 F restant dû sur elle. Capital restant dû
      // du contrat = 0 (1ʳᵉ) + 206 000 (2ᵉ) = 206 000 F — très différent du
      // montant initial (500 000) ET du calcul prorata qu'aurait donné
      // l'ancienne formule (≈ 201 961 F, cf. DEC-A13).
      await admin.query(
        `INSERT INTO installments (schedule_id, due_date, principal, interest, fees, total, paid_amount, status) VALUES
         ($1, CURRENT_DATE - 30, 200000, 4000, 0, 204000, 204000, 'payee'),
         ($1, CURRENT_DATE, 300000, 6000, 0, 306000, 100000, 'partielle')`,
        [sch.rows[0].id]
      );
      const portfolio = (await service.portfolio(clientId)) as {
        contracts: { id: string; amount: number; capitalOutstanding: number }[];
      };
      const contract = portfolio.contracts.find(c => c.id === ct.rows[0].id);
      expect(contract).toBeTruthy();
      expect(Number(contract!.amount)).toBe(500000);
      expect(Number(contract!.capitalOutstanding)).toBe(206000);
      expect(Number(contract!.capitalOutstanding)).not.toBe(Number(contract!.amount));
    }
  );
});

describe('espace client — durcissement (0065)', () => {
  const PHONE2 = '+221770000016';
  let client2: string;
  const sent: string[] = [];

  beforeAll(async () => {
    if (!reachable) return;
    // Capture le canal de livraison : le test lit le code SANS passer par un log.
    setOtpSender({
      send: ({ code }) => {
        sent.push(code);
        return Promise.resolve();
      },
    });
    const c = await admin.query<{ id: string }>(
      `INSERT INTO clients (structure_id, last_name, phone, status)
       VALUES ($1, 'Ndiaye', $2, 'client') RETURNING id`,
      [structureId, PHONE2]
    );
    client2 = c.rows[0].id;
  });

  const resetOtps = async () => {
    await admin.query(`DELETE FROM client_otps WHERE client_id = $1::uuid`, [client2]);
    sent.length = 0;
  };

  it.skipIf(!reachable)('V-04 : le code est livré par le canal OTP et vérifie bien', async () => {
    await resetOtps();
    await service.requestOtp(PHONE2);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^\d{6}$/);
    const result = await service.verifyOtp(PHONE2, sent[0]);
    expect(typeof result.token).toBe('string');
  });

  it.skipIf(!reachable)('V-04 : generateOtpCode produit toujours 6 chiffres', () => {
    for (let i = 0; i < 200; i += 1) expect(generateOtpCode()).toMatch(/^\d{6}$/);
  });

  it.skipIf(!reachable)(
    'V-01 : redemander un code ne remet PAS le compteur de tentatives à zéro',
    async () => {
      await resetOtps();
      // 5 essais ratés répartis sur plusieurs codes (le contournement d'avant 0065).
      for (let i = 0; i < 3; i += 1) {
        await admin.query(
          `INSERT INTO client_otps (client_id, purpose, code_hash, expires_at, attempts)
           VALUES ($1::uuid, 'client_login', $2, now() + interval '5 minutes', $3)`,
          [client2, hashOtpCode('111111'), i === 2 ? 1 : 2]
        );
      }
      // Le total (2 + 2 + 1 = 5) atteint le plafond : même le BON code est refusé.
      await admin.query(
        `INSERT INTO client_otps (client_id, purpose, code_hash, expires_at)
         VALUES ($1::uuid, 'client_login', $2, now() + interval '5 minutes')`,
        [client2, hashOtpCode('424242')]
      );
      await expect(service.verifyOtp(PHONE2, '424242')).rejects.toMatchObject({
        code: 'otp_attempts_exceeded',
      });
    }
  );

  it.skipIf(!reachable)('V-01 : les demandes de code sont plafonnées par client', async () => {
    await resetOtps();
    for (let i = 0; i < 6; i += 1) {
      // Réponse identique à chaque fois : aucune fuite sur le plafond.
      await expect(service.requestOtp(PHONE2)).resolves.toEqual({ expiresIn: 300 });
    }
    const n = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM client_otps WHERE client_id = $1::uuid`,
      [client2]
    );
    expect(n.rows[0].n).toBe(3);
    expect(sent).toHaveLength(3);
  });

  it.skipIf(!reachable)('V-03 : un jeton sans session serveur active est refusé', async () => {
    await resetOtps();
    await service.requestOtp(PHONE2);
    const { token } = await service.verifyOtp(PHONE2, sent[0]);
    const session = await service.authenticate(token);
    expect(session?.cid).toBe(client2);

    // Déconnexion : le MÊME jeton, encore signé et non expiré, ne passe plus.
    await service.logout(session!.jti);
    await expect(service.authenticate(token)).resolves.toBeNull();
  });

  it.skipIf(!reachable)('V-03 : « tous mes appareils » révoque toutes les sessions', async () => {
    await resetOtps();
    await service.requestOtp(PHONE2);
    const a = await service.verifyOtp(PHONE2, sent[0]);
    await resetOtps();
    await service.requestOtp(PHONE2);
    const b = await service.verifyOtp(PHONE2, sent[0]);
    await expect(service.authenticate(a.token)).resolves.not.toBeNull();
    await expect(service.authenticate(b.token)).resolves.not.toBeNull();

    const revoked = await service.logoutAll(client2);
    expect(revoked).toBeGreaterThanOrEqual(2);
    await expect(service.authenticate(a.token)).resolves.toBeNull();
    await expect(service.authenticate(b.token)).resolves.toBeNull();
  });

  it.skipIf(!reachable)('V-03 : un jeton sans jti ou falsifié est refusé', async () => {
    await expect(service.authenticate('pas-un-jwt')).resolves.toBeNull();
    // Ancien format (cid seul, sans jti) : refusé par verifyClientToken.
    const { SignJWT } = await import('jose');
    const legacy = await new SignJWT({ cid: client2 })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('dev-client-secret-change-me'));
    await expect(service.authenticate(legacy)).resolves.toBeNull();
  });

  it.skipIf(!reachable)(
    'V-02 : deux fiches actives ne peuvent plus partager un numéro',
    async () => {
      await expect(
        admin.query(
          `INSERT INTO clients (structure_id, last_name, phone, status)
         VALUES ($1, 'Usurpateur', $2, 'prospect')`,
          [structureId, PHONE2]
        )
      ).rejects.toMatchObject({ code: '23505' });
    }
  );

  it.skipIf(!reachable)('V-10 : email et téléphone des utilisateurs sont uniques', async () => {
    const mk = (email: string, phone: string) =>
      admin.query(
        `INSERT INTO users (structure_id, level, email, phone, first_name, last_name, password_hash)
         VALUES ($1, 'operateur', $2, $3, 'A', 'B', 'x')`,
        [structureId, email, phone]
      );
    await mk('unique.cp@asuka.test', '+221770009901');
    // Même email à la casse près : refusé (index sur lower(email)).
    await expect(mk('UNIQUE.CP@asuka.test', '+221770009902')).rejects.toMatchObject({
      code: '23505',
    });
    await expect(mk('autre.cp@asuka.test', '+221770009901')).rejects.toMatchObject({
      code: '23505',
    });
    await admin.query(`DELETE FROM users WHERE email = 'unique.cp@asuka.test'`);
  });
});

describe('espace client — session courte et numéros E.164 (0066)', () => {
  const PHONE3 = '+221770000026';
  let client3: string;
  const sent: string[] = [];

  beforeAll(async () => {
    if (!reachable) return;
    setOtpSender({
      send: ({ code }) => {
        sent.push(code);
        return Promise.resolve();
      },
    });
    const c = await admin.query<{ id: string }>(
      `INSERT INTO clients (structure_id, last_name, phone, status)
       VALUES ($1, 'Sow', $2, 'client') RETURNING id`,
      [structureId, PHONE3]
    );
    client3 = c.rows[0].id;
  });

  const login = async (): Promise<string> => {
    await admin.query(`DELETE FROM client_otps WHERE client_id = $1::uuid`, [client3]);
    sent.length = 0;
    await service.requestOtp(PHONE3);
    return (await service.verifyOtp(PHONE3, sent[0])).token;
  };

  it.skipIf(!reachable)(
    'A3 : le même client est trouvé quelle que soit l’écriture du numéro',
    async () => {
      for (const written of ['77 000 00 26', '+221 77 000 00 26', '00221770000026', '0770000026']) {
        await admin.query(`DELETE FROM client_otps WHERE client_id = $1::uuid`, [client3]);
        sent.length = 0;
        await service.requestOtp(written);
        expect(sent, `écriture ${written}`).toHaveLength(1);
        await expect(service.verifyOtp(written, sent[0])).resolves.toHaveProperty('token');
      }
    }
  );

  it.skipIf(!reachable)(
    'A3 : un numéro illisible se comporte comme un numéro inconnu',
    async () => {
      await expect(service.requestOtp('pas-un-numero')).resolves.toEqual({ expiresIn: 300 });
      await expect(service.verifyOtp('pas-un-numero', '123456')).rejects.toThrow(/Code incorrect/);
    }
  );

  it.skipIf(!reachable)('A2 : le jeton d’accès dure 30 minutes, pas 8 heures', async () => {
    const token = await login();
    const { jwtVerify } = await import('jose');
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode('dev-client-secret-change-me')
    );
    const ttl = (payload.exp ?? 0) - (payload.iat ?? 0);
    expect(ttl).toBe(30 * 60);
  });

  it.skipIf(!reachable)(
    'A2 : refresh fait tourner la session et révoque l’ancien jeton',
    async () => {
      const old = await login();
      const renewed = await service.refresh(old);
      expect(renewed).not.toBeNull();
      expect(renewed!.token).not.toBe(old);
      expect(renewed!.expiresIn).toBeLessThanOrEqual(30 * 60);

      await expect(service.authenticate(renewed!.token)).resolves.toMatchObject({ cid: client3 });
      // L'ancien jeton (volé ?) ne fonctionne plus, ni pour lire ni pour se renouveler.
      await expect(service.authenticate(old)).resolves.toBeNull();
      await expect(service.refresh(old)).resolves.toBeNull();
    }
  );

  it.skipIf(!reachable)(
    'A2 : un jeton échu se renouvelle tant que la session est active',
    async () => {
      const token = await login();
      const session = await service.authenticate(token);
      // Jeton d'accès déjà échu (signé il y a plus de 30 min), session serveur intacte.
      const { signClientToken } = await import('./client-tokens.js');
      const { SignJWT } = await import('jose');
      const expired = await new SignJWT({ cid: client3 })
        .setProtectedHeader({ alg: 'HS256' })
        .setJti(session!.jti)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 1800)
        .sign(new TextEncoder().encode('dev-client-secret-change-me'));
      expect(signClientToken).toBeTypeOf('function');
      await expect(service.authenticate(expired)).resolves.toBeNull(); // échu : refusé en lecture
      await expect(service.refresh(expired)).resolves.not.toBeNull(); // mais renouvelable
    }
  );

  it.skipIf(!reachable)(
    'A2 : le renouvellement ne prolonge jamais la session au-delà de 8 h',
    async () => {
      const token = await login();
      const session = await service.authenticate(token);
      // Session qui expire dans 10 minutes : le nouveau jeton ne peut pas dépasser ce plafond.
      await admin.query(
        `UPDATE client_sessions SET expires_at = now() + interval '10 minutes' WHERE jti = $1::uuid`,
        [session!.jti]
      );
      const renewed = await service.refresh(token);
      expect(renewed!.expiresIn).toBeLessThanOrEqual(600);
      // Session échue : plus de renouvellement, il faut un nouveau code.
      await admin.query(
        `UPDATE client_sessions SET expires_at = now() - interval '1 second' WHERE client_id = $1::uuid`,
        [client3]
      );
      await expect(service.refresh(renewed!.token)).resolves.toBeNull();
    }
  );

  it.skipIf(!reachable)('A2 : une session révoquée ne se renouvelle pas', async () => {
    const token = await login();
    const session = await service.authenticate(token);
    await service.logout(session!.jti);
    await expect(service.refresh(token)).resolves.toBeNull();
  });
});

describe('espace client — échec de livraison SMS (A1)', () => {
  it.skipIf(!reachable)(
    'la réponse reste identique que l’envoi réussisse ou échoue (anti-énumération)',
    async () => {
      setOtpSender({ send: () => Promise.reject(new Error('fournisseur indisponible')) });
      const known = await service.requestOtp(PHONE);
      const unknown = await service.requestOtp('+22199999998');
      expect(known).toEqual(unknown);
      expect(known).toEqual({ expiresIn: 300 });
    }
  );
});
