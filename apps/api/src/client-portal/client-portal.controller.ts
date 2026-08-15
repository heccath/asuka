// Espace client (P6/E6) : portefeuille self-service pour les clients finaux.
//
// Modèle de sécurité : les clients ne sont PAS des utilisateurs internes —
// pas de mot de passe, connexion par téléphone + OTP (client_otps, migration
// 0023) et jeton dédié (claim cid). Toutes les routes sont publiques et ne
// passent donc pas par le middleware tenant : l'accès aux données se fait
// exclusivement via les fonctions SECURITY DEFINER de la migration 0023.
import { Body, Controller, Get, Headers, Post } from '@nestjs/common';

import { AuthError } from '../auth/errors.js';
import { hashOtpCode } from '../auth/otp.js';
import { pool } from '../db/client.js';

import { verifyClientToken } from './client-tokens.js';

export class ClientPortalService {
  /** Demande de code de connexion (anti-énumération : réponse identique
   *  que le téléphone soit connu ou non). */
  async requestOtp(phone: string): Promise<{ expiresIn: number }> {
    const rows = await pool.query<{ id: string }>(
      `SELECT id FROM app_client_find_by_phone($1)`,
      [phone]
    );
    if (rows.rowCount === 0) {
      return { expiresIn: 300 };
    }
    const clientId = rows.rows[0].id;
    const code = String(Math.floor(Math.random() * 10 ** 6)).padStart(6, '0');
    await pool.query(
      `INSERT INTO client_otps (client_id, purpose, code_hash, expires_at)
       VALUES ($1, 'client_login', $2, now() + interval '5 minutes')`,
      [clientId, hashOtpCode(code)]
    );
    // Livraison console (pas de passerelle SMS en place, cf. auth/otp.ts).
    console.log(`[OTP client dev] client=${clientId} : ${code}`);
    return { expiresIn: 300 };
  }

  /** Vérifie le code et délivre un jeton client. */
  async verifyOtp(phone: string, code: string): Promise<{ token: string }> {
    const client = await pool.query<{ id: string }>(
      `SELECT id FROM app_client_find_by_phone($1)`,
      [phone]
    );
    if (client.rowCount === 0) {
      throw new AuthError('invalid_credentials', 'Code incorrect.');
    }
    const clientId = client.rows[0].id;
    const otp = await pool.query<{ id: string; attempts: number }>(
      `SELECT id, attempts FROM client_otps
       WHERE client_id = $1 AND purpose = 'client_login' AND verified_at IS NULL
         AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1`,
      [clientId]
    );
    if (otp.rowCount === 0) {
      throw new AuthError('otp_expired', 'Code expiré — demandez-en un nouveau.');
    }
    if (otp.rows[0].attempts >= 5) {
      throw new AuthError('otp_attempts_exceeded', 'Trop de tentatives — demandez un nouveau code.');
    }
    const match = await pool.query<{ ok: boolean }>(
      `SELECT code_hash = $1::text AS ok FROM client_otps WHERE id = $2`,
      [hashOtpCode(code), otp.rows[0].id]
    );
    if (!match.rows[0].ok) {
      await pool.query(
        `UPDATE client_otps SET attempts = attempts + 1 WHERE id = $1`,
        [otp.rows[0].id]
      );
      throw new AuthError('otp_invalid', 'Code incorrect.');
    }
    await pool.query(
      `UPDATE client_otps SET verified_at = now() WHERE id = $1`,
      [otp.rows[0].id]
    );
    const { signClientToken } = await import('./client-tokens.js');
    return { token: await signClientToken(clientId) };
  }

  /** Portefeuille du client connecté (contrats, échéances, épargne). */
  async portfolio(clientId: string): Promise<unknown> {
    const rows = await pool.query<{ portfolio: unknown }>(
      `SELECT app_client_portfolio($1::uuid) AS portfolio`,
      [clientId]
    );
    if (rows.rowCount === 0) throw new AuthError('unauthorized', 'Client introuvable.');
    return rows.rows[0].portfolio;
  }
}

const service = new ClientPortalService();

@Controller('api/v1/client')
export class ClientPortalController {
  @Post('auth/request')
  async request(@Body() body: { phone?: string }) {
    const phone = (body.phone ?? '').trim();
    if (!phone) throw new AuthError('invalid_credentials', 'Téléphone requis.', 400);
    return service.requestOtp(phone);
  }

  @Post('auth/verify')
  async verify(@Body() body: { phone?: string; code?: string }) {
    const phone = (body.phone ?? '').trim();
    const code = (body.code ?? '').trim();
    if (!phone || !code) throw new AuthError('invalid_credentials', 'Téléphone et code requis.', 400);
    return service.verifyOtp(phone, code);
  }

  @Get('me')
  async me(@Headers('authorization') authorization?: string) {
    const token = authorization?.replace(/^Bearer\s+/i, '') ?? '';
    const payload = await verifyClientToken(token);
    if (!payload) throw new AuthError('unauthorized', 'Session client expirée.');
    return service.portfolio(payload.cid);
  }
}
