// Adaptateur SMS : contenu de la requête, reprises, refus définitifs, et — surtout —
// absence du code OTP dans les erreurs.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  assertSmsGatewayConfigured,
  buildOtpSender,
  HttpSmsSender,
  SmsDeliveryError,
} from './sms-sender.js';

interface Received {
  headers: IncomingMessage['headers'];
  body: { to: string; from: string; message: string };
}

let server: Server;
let url = '';
let received: Received[] = [];
/** Statuts à renvoyer, dans l'ordre ; 200 une fois la liste épuisée. */
let script: number[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', c => chunks.push(c as Buffer));
    req.on('end', () => {
      received.push({
        headers: req.headers,
        body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Received['body'],
      });
      res.statusCode = script.shift() ?? 200;
      res.end('{}');
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/sms`;
});

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

beforeEach(() => {
  received = [];
  script = [];
});

const sender = (extra: Partial<ConstructorParameters<typeof HttpSmsSender>[0]> = {}) =>
  new HttpSmsSender({ url, apiKey: 'cle-secrete', backoffMs: 1, ...extra });

describe('HttpSmsSender (A1)', () => {
  it('poste destinataire, expéditeur et message, avec la clé en Bearer', async () => {
    await sender({ senderId: 'MaMicrofinance' }).send({
      recipient: '+221771234567',
      purpose: 'client_login',
      code: '482915',
    });
    expect(received).toHaveLength(1);
    expect(received[0].headers.authorization).toBe('Bearer cle-secrete');
    expect(received[0].body.to).toBe('+221771234567');
    expect(received[0].body.from).toBe('MaMicrofinance');
    expect(received[0].body.message).toContain('482915');
    expect(received[0].body.message).toContain('5 minutes');
  });

  it('place la clé brute dans un en-tête personnalisé', async () => {
    await sender({ authHeader: 'X-API-Key' }).send({
      recipient: '+221771234567',
      purpose: 'client_login',
      code: '111111',
    });
    expect(received[0].headers['x-api-key']).toBe('cle-secrete');
    expect(received[0].headers.authorization).toBeUndefined();
  });

  it('reprend après un 503 puis réussit', async () => {
    script = [503, 502];
    await sender().send({ recipient: '+221771234567', purpose: 'client_login', code: '222222' });
    expect(received).toHaveLength(3);
  });

  it('ne reprend pas sur un refus définitif (401)', async () => {
    script = [401];
    await expect(
      sender().send({ recipient: '+221771234567', purpose: 'client_login', code: '333333' })
    ).rejects.toMatchObject({ status: 401, attempts: 1 });
    expect(received).toHaveLength(1);
  });

  it('abandonne après les reprises et le signale', async () => {
    script = [500, 500, 500, 500];
    await expect(
      sender({ maxRetries: 2 }).send({
        recipient: '+221771234567',
        purpose: 'client_login',
        code: '444444',
      })
    ).rejects.toBeInstanceOf(SmsDeliveryError);
    expect(received).toHaveLength(3);
  });

  it('V-05 : le code et la clé ne figurent jamais dans l’erreur', async () => {
    script = [500, 500, 500];
    const err = await sender()
      .send({ recipient: '+221771234567', purpose: 'client_login', code: '987654' })
      .catch((e: unknown) => e as Error);
    expect(err).toBeInstanceOf(SmsDeliveryError);
    const text = `${(err as Error).message} ${JSON.stringify(err)}`;
    expect(text).not.toContain('987654');
    expect(text).not.toContain('cle-secrete');
  });

  it('échec réseau (port fermé) : erreur sans statut', async () => {
    const closed = new HttpSmsSender({
      url: 'http://127.0.0.1:1/sms',
      backoffMs: 1,
      maxRetries: 1,
    });
    await expect(
      closed.send({ recipient: '+221771234567', purpose: 'client_login', code: '555555' })
    ).rejects.toMatchObject({ status: null, attempts: 2 });
  });
});

describe('buildOtpSender', () => {
  it('reste sur le canal par défaut sans SMS_PROVIDER_URL', () => {
    expect(buildOtpSender({} as NodeJS.ProcessEnv)).toBeUndefined();
  });
  it('active l’adaptateur HTTP quand le fournisseur est configuré', () => {
    expect(
      buildOtpSender({ SMS_PROVIDER_URL: 'https://sms.example/api' } as NodeJS.ProcessEnv)
    ).toBeInstanceOf(HttpSmsSender);
  });
});

describe('assertSmsGatewayConfigured (RG-Q1-FAILFAST)', () => {
  it('refuse le démarrage en production sans passerelle', () => {
    expect(() =>
      assertSmsGatewayConfigured({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)
    ).toThrow(/SMS_PROVIDER_URL est obligatoire en production/);
  });

  it('démarre en production avec une passerelle configurée', () => {
    expect(() =>
      assertSmsGatewayConfigured({
        NODE_ENV: 'production',
        SMS_PROVIDER_URL: 'https://sms.example/api',
      } as NodeJS.ProcessEnv)
    ).not.toThrow();
  });

  it('ne bloque jamais en dehors de production (développement, test)', () => {
    expect(() =>
      assertSmsGatewayConfigured({ NODE_ENV: 'development' } as NodeJS.ProcessEnv)
    ).not.toThrow();
    expect(() =>
      assertSmsGatewayConfigured({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)
    ).not.toThrow();
  });

  it('accepte un booléen explicite indépendant de SMS_PROVIDER_URL (chemin main.ts)', () => {
    expect(() =>
      assertSmsGatewayConfigured({ NODE_ENV: 'production' } as NodeJS.ProcessEnv, true)
    ).not.toThrow();
  });
});
