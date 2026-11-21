// Espace client (P6/E6) : portefeuille self-service pour les clients finaux.
//
// Modèle de sécurité : les clients ne sont PAS des utilisateurs internes —
// pas de mot de passe, connexion par téléphone + OTP (client_otps, migration
// 0023) et jeton dédié (claims cid + jti). Toutes les routes sont publiques et
// ne passent donc pas par le middleware tenant : l'accès aux données se fait
// exclusivement via les fonctions SECURITY DEFINER de la migration 0023.
//
// Durcissement (migration 0065, plan-conformite.md) :
//  - V-01 : les tentatives sont comptées par CLIENT et par FENÊTRE de 15 min,
//    pas par ligne OTP (redemander un code ne remet plus le compteur à zéro) ;
//    les demandes de code sont plafonnées par client sur la même fenêtre ;
//  - V-03 : session serveur révocable (client_sessions), logout, « tous mes
//    appareils » ;
//  - V-04 : code généré par crypto.randomInt (generateOtpCode) ;
//  - V-05 : plus de code en clair dans les journaux (canal OtpSender) ;
//  - V-02 : un numéro ambigu est refusé, jamais résolu « au hasard ».
import { Body, Controller, Get, Headers, Logger, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import {
  generateOtpCode,
  getOtpSender,
  hashOtpCode,
  OTP_MAX_ATTEMPTS,
  OTP_TTL_SECONDS,
} from '../auth/otp.js';
import { normalizePhone } from '../common/phone.js';
import { pool } from '../db/client.js';

import {
  CLIENT_ACCESS_TTL_SECONDS,
  CLIENT_SESSION_MAX_SECONDS,
  signClientToken,
  verifyClientToken,
} from './client-tokens.js';

/** Fenêtre de comptage (tentatives de saisie, demandes de code). */
const WINDOW_MINUTES = 15;
/** Demandes de code autorisées par client sur la fenêtre. */
const MAX_REQUESTS_PER_WINDOW = 3;

const logger = new Logger('ClientPortal');

export interface SessionMeta {
  ip?: string;
  userAgent?: string;
}

export class ClientPortalService {
  /** Résout le client d'un numéro. Un numéro ambigu (plusieurs fiches actives)
   *  est refusé : une résolution silencieuse sur un identifiant
   *  d'authentification mènerait au portefeuille d'un tiers (V-02). */
  private async findClient(rawPhone: string): Promise<string | null> {
    // Numéro ramené au format E.164 : « 77 123 45 67 » et « +221771234567 »
    // désignent le même client. Illisible = inconnu (réponse identique).
    const phone = normalizePhone(rawPhone);
    if (!phone) return null;
    const rows = await pool.query<{ id: string }>(`SELECT id FROM app_client_find_by_phone($1)`, [
      phone,
    ]);
    if (rows.rowCount === 0) return null;
    if (rows.rowCount !== 1) {
      throw new AuthError('invalid_credentials', 'Code incorrect.');
    }
    return rows.rows[0].id;
  }

  /** Demande de code de connexion (anti-énumération : réponse identique
   *  que le téléphone soit connu, inconnu ou plafonné). */
  async requestOtp(phone: string): Promise<{ expiresIn: number }> {
    const response = { expiresIn: OTP_TTL_SECONDS };
    const clientId = await this.findClient(phone);
    if (!clientId) return response;

    // Plafond de demandes par client : sans lui, chaque demande offrait un
    // nouveau code et, avant 0065, un compteur d'essais remis à zéro.
    const recent = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM client_otps
        WHERE client_id = $1 AND purpose = 'client_login'
          AND created_at > now() - make_interval(mins => $2)`,
      [clientId, WINDOW_MINUTES]
    );
    if (recent.rows[0].n >= MAX_REQUESTS_PER_WINDOW) return response;

    const code = generateOtpCode();
    await pool.query(
      `INSERT INTO client_otps (client_id, purpose, code_hash, expires_at)
       VALUES ($1, 'client_login', $2, now() + make_interval(secs => $3))`,
      [clientId, hashOtpCode(code), OTP_TTL_SECONDS]
    );
    try {
      await getOtpSender().send({
        recipient: normalizePhone(phone) ?? phone,
        purpose: 'client_login',
        code,
      });
    } catch (err) {
      // Réponse identique en cas d'échec d'envoi : une erreur visible uniquement pour
      // les numéros connus révélerait quels clients existent (anti-énumération).
      // Le code n'est jamais journalisé ; seul le motif de l'échec l'est.
      logger.error(
        `Livraison du code client impossible : ${err instanceof Error ? err.message : 'erreur inconnue'}`
      );
    }
    return response;
  }

  /** Vérifie le code et délivre un jeton client lié à une session serveur. */
  async verifyOtp(
    phone: string,
    code: string,
    meta: SessionMeta = {}
  ): Promise<{ token: string; expiresIn: number }> {
    const clientId = await this.findClient(phone);
    if (!clientId) {
      throw new AuthError('invalid_credentials', 'Code incorrect.');
    }

    // Verrou par client sur la fenêtre : somme des essais ratés de TOUS les
    // codes récents, pas seulement de celui qui est actif.
    const failed = await pool.query<{ n: number }>(
      `SELECT COALESCE(sum(attempts), 0)::int AS n FROM client_otps
        WHERE client_id = $1 AND purpose = 'client_login'
          AND created_at > now() - make_interval(mins => $2)`,
      [clientId, WINDOW_MINUTES]
    );
    if (failed.rows[0].n >= OTP_MAX_ATTEMPTS) {
      throw new AuthError(
        'otp_attempts_exceeded',
        'Trop de tentatives — réessayez dans quelques minutes.',
        429
      );
    }

    const otp = await pool.query<{ id: string }>(
      `SELECT id FROM client_otps
        WHERE client_id = $1 AND purpose = 'client_login' AND verified_at IS NULL
          AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1`,
      [clientId]
    );
    if (otp.rowCount === 0) {
      throw new AuthError('otp_expired', 'Code expiré — demandez-en un nouveau.');
    }
    const otpId = otp.rows[0].id;

    const match = await pool.query<{ ok: boolean }>(
      `SELECT code_hash = $1::text AS ok FROM client_otps WHERE id = $2`,
      [hashOtpCode(code), otpId]
    );
    if (!match.rows[0].ok) {
      await pool.query(`UPDATE client_otps SET attempts = attempts + 1 WHERE id = $1`, [otpId]);
      throw new AuthError('otp_invalid', 'Code incorrect.');
    }

    // Succès : tous les codes en attente du client sont consommés (un code
    // ancien ne peut plus servir) et le compteur de la fenêtre repart à zéro.
    // Sans risque : seul le détenteur du bon code arrive ici.
    await pool.query(
      `UPDATE client_otps SET verified_at = COALESCE(verified_at, now()), attempts = 0
        WHERE client_id = $1 AND purpose = 'client_login'
          AND created_at > now() - make_interval(mins => $2)`,
      [clientId, WINDOW_MINUTES]
    );

    const session = await pool.query<{ jti: string }>(
      `INSERT INTO client_sessions (client_id, expires_at, user_agent, ip)
       VALUES ($1, now() + make_interval(secs => $2), $3, $4)
       RETURNING jti`,
      [
        clientId,
        CLIENT_SESSION_MAX_SECONDS,
        meta.userAgent?.slice(0, 255) ?? null,
        meta.ip?.slice(0, 64) ?? null,
      ]
    );
    return {
      token: await signClientToken(clientId, session.rows[0].jti, CLIENT_ACCESS_TTL_SECONDS),
      expiresIn: CLIENT_ACCESS_TTL_SECONDS,
    };
  }

  /** Authentifie un jeton : signature valide ET session serveur active. */
  async authenticate(token: string): Promise<{ cid: string; jti: string } | null> {
    const payload = await verifyClientToken(token);
    if (!payload) return null;
    const session = await pool.query(
      `SELECT 1 FROM client_sessions
        WHERE jti = $1 AND client_id = $2 AND revoked_at IS NULL AND expires_at > now()`,
      [payload.jti, payload.cid]
    );
    return session.rowCount === 1 ? payload : null;
  }

  /** Renouvelle un jeton sans nouveau code : l'ancienne session est révoquée et
   *  une nouvelle (nouveau `jti`) la remplace, en CONSERVANT l'expiration absolue
   *  d'origine — renouveler ne prolonge jamais la session au-delà de 8 h.
   *  Un jeton déjà échu est accepté (jusqu'à l'expiration de la session). */
  async refresh(
    token: string,
    meta: SessionMeta = {}
  ): Promise<{ token: string; expiresIn: number } | null> {
    const payload = await verifyClientToken(token, { allowExpired: true });
    if (!payload) return null;
    // Une seule instruction : la révocation de l'ancienne session et la création
    // de la nouvelle sont atomiques (un double renouvellement concurrent ne
    // produit qu'une session).
    const rotated = await pool.query<{ jti: string; expires_at: Date }>(
      `WITH old AS (
         UPDATE client_sessions SET revoked_at = now()
          WHERE jti = $1 AND client_id = $2 AND revoked_at IS NULL AND expires_at > now()
          RETURNING client_id, expires_at
       )
       INSERT INTO client_sessions (client_id, expires_at, user_agent, ip)
       SELECT client_id, expires_at, $3, $4 FROM old
       RETURNING jti, expires_at`,
      [
        payload.jti,
        payload.cid,
        meta.userAgent?.slice(0, 255) ?? null,
        meta.ip?.slice(0, 64) ?? null,
      ]
    );
    if (rotated.rowCount !== 1) return null;
    const remaining = Math.floor((rotated.rows[0].expires_at.getTime() - Date.now()) / 1000);
    const ttl = Math.min(CLIENT_ACCESS_TTL_SECONDS, remaining);
    if (ttl < 1) return null;
    return { token: await signClientToken(payload.cid, rotated.rows[0].jti, ttl), expiresIn: ttl };
  }

  /** Révoque la session courante. */
  async logout(jti: string): Promise<void> {
    await pool.query(
      `UPDATE client_sessions SET revoked_at = now() WHERE jti = $1 AND revoked_at IS NULL`,
      [jti]
    );
  }

  /** « Me déconnecter de tous mes appareils ». */
  async logoutAll(clientId: string): Promise<number> {
    const res = await pool.query(
      `UPDATE client_sessions SET revoked_at = now()
        WHERE client_id = $1 AND revoked_at IS NULL`,
      [clientId]
    );
    return res.rowCount ?? 0;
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

function bearer(authorization?: string): string {
  return authorization?.replace(/^Bearer\s+/i, '') ?? '';
}

@Controller('api/v1/client')
export class ClientPortalController {
  private async requireSession(authorization?: string) {
    const session = await service.authenticate(bearer(authorization));
    if (!session) throw new AuthError('unauthorized', 'Session client expirée.');
    return session;
  }

  @Post('auth/request')
  async request(@Body() body: { phone?: string }) {
    const phone = (body.phone ?? '').trim();
    if (!phone) throw new AuthError('invalid_credentials', 'Téléphone requis.', 400);
    return service.requestOtp(phone);
  }

  @Post('auth/verify')
  async verify(@Body() body: { phone?: string; code?: string }, @Req() req: Request) {
    const phone = (body.phone ?? '').trim();
    const code = (body.code ?? '').trim();
    if (!phone || !code)
      throw new AuthError('invalid_credentials', 'Téléphone et code requis.', 400);
    return service.verifyOtp(phone, code, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('auth/refresh')
  async refresh(@Headers('authorization') authorization: string | undefined, @Req() req: Request) {
    const renewed = await service.refresh(bearer(authorization), {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    if (!renewed) throw new AuthError('unauthorized', 'Session client expirée.');
    return renewed;
  }

  @Post('auth/logout')
  async logout(@Headers('authorization') authorization?: string) {
    const session = await this.requireSession(authorization);
    await service.logout(session.jti);
    return { ok: true };
  }

  @Post('auth/logout-all')
  async logoutAll(@Headers('authorization') authorization?: string) {
    const session = await this.requireSession(authorization);
    const revoked = await service.logoutAll(session.cid);
    return { ok: true, revoked };
  }

  @Get('me')
  async me(@Headers('authorization') authorization?: string) {
    const session = await this.requireSession(authorization);
    return service.portfolio(session.cid);
  }
}
