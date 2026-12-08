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
import { Body, Controller, Get, Headers, HttpCode, Logger, Patch, Post, Req } from '@nestjs/common';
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
import { getPool } from '../db/client.js';
import { establishmentContext, getRequestPool } from '../db/establishment-context.js';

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
    const rows = await getRequestPool().query<{ id: string }>(
      `SELECT id FROM app_client_find_by_phone($1)`,
      [phone]
    );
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
    const recent = await getRequestPool().query<{ n: number }>(
      `SELECT count(*)::int AS n FROM client_otps
        WHERE client_id = $1 AND purpose = 'client_login'
          AND created_at > now() - make_interval(mins => $2)`,
      [clientId, WINDOW_MINUTES]
    );
    if (recent.rows[0].n >= MAX_REQUESTS_PER_WINDOW) return response;

    const code = generateOtpCode();
    await getRequestPool().query(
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
    const failed = await getRequestPool().query<{ n: number }>(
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

    const otp = await getRequestPool().query<{ id: string }>(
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

    const match = await getRequestPool().query<{ ok: boolean }>(
      `SELECT code_hash = $1::text AS ok FROM client_otps WHERE id = $2`,
      [hashOtpCode(code), otpId]
    );
    if (!match.rows[0].ok) {
      await getRequestPool().query(`UPDATE client_otps SET attempts = attempts + 1 WHERE id = $1`, [
        otpId,
      ]);
      throw new AuthError('otp_invalid', 'Code incorrect.');
    }

    // Succès : tous les codes en attente du client sont consommés (un code
    // ancien ne peut plus servir) et le compteur de la fenêtre repart à zéro.
    // Sans risque : seul le détenteur du bon code arrive ici.
    await getRequestPool().query(
      `UPDATE client_otps SET verified_at = COALESCE(verified_at, now()), attempts = 0
        WHERE client_id = $1 AND purpose = 'client_login'
          AND created_at > now() - make_interval(mins => $2)`,
      [clientId, WINDOW_MINUTES]
    );

    const session = await getRequestPool().query<{ jti: string }>(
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
    const session = await getRequestPool().query(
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
    const rotated = await getRequestPool().query<{ jti: string; expires_at: Date }>(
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
    await getRequestPool().query(
      `UPDATE client_sessions SET revoked_at = now() WHERE jti = $1 AND revoked_at IS NULL`,
      [jti]
    );
  }

  // Phase 7 (fin-B8) : modification du profil — nom/e-mail LIBRES (ne sont
  // pas l'identifiant de connexion), téléphone soumis à une NOUVELLE
  // vérification OTP (voir requestPhoneChange/confirmPhoneChange ci-dessous)
  // avant d'être appliqué.
  async updateProfile(
    clientId: string,
    input: { firstName?: string; lastName?: string; email?: string }
  ): Promise<{ id: string }> {
    const sets: string[] = [];
    const values: unknown[] = [];
    let i = 1;
    if (input.firstName !== undefined) {
      sets.push(`first_name = $${i++}`);
      values.push(input.firstName);
    }
    if (input.lastName !== undefined) {
      sets.push(`last_name = $${i++}`);
      values.push(input.lastName);
    }
    if (input.email !== undefined) {
      sets.push(`email = $${i++}`);
      values.push(input.email);
    }
    if (sets.length === 0) return { id: clientId };
    sets.push(`updated_at = now()`);
    await getRequestPool().query(`UPDATE clients SET ${sets.join(', ')} WHERE id = $${i}`, [
      ...values,
      clientId,
    ]);
    return { id: clientId };
  }

  /** Demande un code OTP pour le NOUVEAU numéro (pas l'ancien) — le client
   *  doit prouver qu'il contrôle le nouveau numéro avant qu'il ne devienne
   *  son identifiant de connexion. */
  async requestPhoneChange(clientId: string, newPhoneRaw: string): Promise<{ expiresIn: number }> {
    const newPhone = normalizePhone(newPhoneRaw);
    if (!newPhone) {
      throw new AuthError('invalid_credentials', 'Numéro invalide.', 400);
    }
    const taken = await getRequestPool().query(
      `SELECT 1 FROM clients WHERE phone = $1 AND deleted_at IS NULL AND id <> $2`,
      [newPhone, clientId]
    );
    if (taken.rowCount && taken.rowCount > 0) {
      throw new AuthError('invalid_credentials', 'Ce numéro est déjà utilisé.', 409);
    }
    const code = generateOtpCode();
    await getRequestPool().query(
      `INSERT INTO client_otps (client_id, purpose, code_hash, target, expires_at)
       VALUES ($1, 'phone_change', $2, $3, now() + make_interval(secs => $4))`,
      [clientId, hashOtpCode(code), newPhone, OTP_TTL_SECONDS]
    );
    try {
      await getOtpSender().send({ recipient: newPhone, purpose: 'phone_change', code });
    } catch (err) {
      logger.error(
        `Livraison du code de changement de numéro impossible : ${err instanceof Error ? err.message : 'erreur inconnue'}`
      );
    }
    return { expiresIn: OTP_TTL_SECONDS };
  }

  /** Vérifie le code envoyé au NOUVEAU numéro et l'applique. */
  async confirmPhoneChange(
    clientId: string,
    newPhoneRaw: string,
    code: string
  ): Promise<{ id: string }> {
    const newPhone = normalizePhone(newPhoneRaw);
    if (!newPhone) {
      throw new AuthError('invalid_credentials', 'Numéro invalide.', 400);
    }
    const otp = await getRequestPool().query<{ id: string }>(
      `SELECT id FROM client_otps
        WHERE client_id = $1 AND purpose = 'phone_change' AND target = $2
          AND verified_at IS NULL AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1`,
      [clientId, newPhone]
    );
    if (otp.rowCount === 0) {
      throw new AuthError('otp_expired', 'Code expiré — demandez-en un nouveau.');
    }
    const otpId = otp.rows[0].id;
    const match = await getRequestPool().query<{ ok: boolean }>(
      `SELECT code_hash = $1::text AS ok FROM client_otps WHERE id = $2`,
      [hashOtpCode(code), otpId]
    );
    if (!match.rows[0].ok) {
      await getRequestPool().query(`UPDATE client_otps SET attempts = attempts + 1 WHERE id = $1`, [
        otpId,
      ]);
      throw new AuthError('otp_invalid', 'Code incorrect.');
    }
    await getRequestPool().query(`UPDATE client_otps SET verified_at = now() WHERE id = $1`, [
      otpId,
    ]);
    try {
      await getRequestPool().query(
        `UPDATE clients SET phone = $1, updated_at = now() WHERE id = $2`,
        [newPhone, clientId]
      );
    } catch {
      // Course avec une autre demande concurrente sur le même numéro — la
      // contrainte d'unicité (clients_phone_key) tranche en dernier recours,
      // jamais contournée par la fenêtre entre la vérification d'unicité de
      // requestPhoneChange et l'application ici.
      throw new AuthError('invalid_credentials', 'Ce numéro est déjà utilisé.', 409);
    }
    return { id: clientId };
  }

  /** « Me déconnecter de tous mes appareils ». */
  async logoutAll(clientId: string): Promise<number> {
    const res = await getRequestPool().query(
      `UPDATE client_sessions SET revoked_at = now()
        WHERE client_id = $1 AND revoked_at IS NULL`,
      [clientId]
    );
    return res.rowCount ?? 0;
  }

  // Phase 7 (fin-B1) : catalogue des produits souscriptibles EN LIGNE
  // uniquement — `souscription_en_ligne`/`libre_service` (migration 0108)
  // n'existaient pas avant cette phase, donc rien ne pouvait être filtré.
  // `products` est un référentiel global (pas de structure_id), lisible par
  // le pool applicatif sans fonction SECURITY DEFINER dédiée.
  async catalogue(): Promise<unknown[]> {
    const rows = await getRequestPool().query<{
      id: string;
      code: string;
      name: string;
      type: string;
      currencies: string[];
      libre_service: boolean;
    }>(
      `SELECT id, code, name, type, currencies, libre_service
         FROM products
        WHERE status = 'actif' AND souscription_en_ligne = true
        ORDER BY name`
    );
    return rows.rows.map(r => ({
      id: r.id,
      code: r.code,
      name: r.name,
      type: r.type,
      currencies: r.currencies,
      libreService: r.libre_service,
    }));
  }

  // Phase 7 (fin-B4) : dépôt de demande de crédit par le client lui-même,
  // rattaché à SA session OTP (pas à un agent qui saisirait pour lui).
  // Avant cette phase, aucune route du portail ne permettait ceci —
  // `submitApplication` (credits/service.ts) n'était accessible qu'au
  // back-office (`POST /api/v1/credits/applications`, jeton interne +
  // `credits.creer`). Appelé directement : `getDb()`/`getPrisma()` (voir
  // db/context.ts) retombent sur `getRequestPool()` quand aucune transaction
  // de requête interne (`requestContext`) n'est posée — ce qui est TOUJOURS
  // le cas ici, le portail client ne passe jamais par le middleware tenant
  // (voir l'en-tête du fichier). Les contrôles métier (KYC, gel LCB-FT,
  // doublon, bornes produit) s'appliquent donc EXACTEMENT comme pour un
  // dépôt au guichet — rien n'est dupliqué ni affaibli pour ce canal.
  async applyForCredit(
    clientId: string,
    input: { productId: string; amount: number; duration: number; consentVersion: string }
  ): Promise<{ id: string; status: string }> {
    const { submitApplication } = await import('../credits/service.js');
    return submitApplication({
      clientId,
      productId: input.productId,
      amount: input.amount,
      duration: input.duration,
      consentVersion: input.consentVersion,
    });
  }

  // Phase 7 (fin-B6) : dépôt de pièce par le client lui-même — absent avant
  // cette phase (aucune route du portail, et `addClientDocument` ne
  // contrôlait ni le type ni la taille du fichier, voir kyc/service.ts).
  async uploadDocument(
    clientId: string,
    input: {
      documentType: 'cni' | 'passeport' | 'justificatif_revenus' | 'contrat' | 'recu';
      storageRef: string;
      mimeType: string;
      sizeBytes: number;
      validUntil?: string;
    }
  ): Promise<{ id: string }> {
    const { addClientDocument } = await import('../kyc/service.js');
    return addClientDocument({
      clientId,
      documentType: input.documentType,
      storageRef: input.storageRef,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      validUntil: input.validUntil,
    });
  }

  /** Portefeuille du client connecté (contrats, échéances, épargne). */
  async portfolio(clientId: string): Promise<unknown> {
    const rows = await getRequestPool().query<{ portfolio: unknown }>(
      `SELECT app_client_portfolio($1::uuid) AS portfolio`,
      [clientId]
    );
    if (rows.rowCount === 0) throw new AuthError('unauthorized', 'Client introuvable.');
    return rows.rows[0].portfolio;
  }

  // RGPD portabilité (phase 6, fin-A4c) : export complet des données
  // personnelles détenues sur le client (profil, consentement, pièces,
  // historique KYC, portefeuille).
  async exportData(clientId: string): Promise<unknown> {
    const rows = await getRequestPool().query<{ data: unknown }>(
      `SELECT app_client_export($1::uuid) AS data`,
      [clientId]
    );
    if (rows.rowCount === 0) throw new AuthError('unauthorized', 'Client introuvable.');
    return rows.rows[0].data;
  }
}

const service = new ClientPortalService();

function bearer(authorization?: string): string {
  return authorization?.replace(/^Bearer\s+/i, '') ?? '';
}

/** Résout le pool de l'IMF portée par un slug explicite (auth/request,
 *  auth/verify — pas encore de jeton) et exécute `fn` sous ce contexte.
 *  `establishmentMiddleware` (global) ne peut pas le faire pour ces deux
 *  routes : il ne lit `est` que dans req.auth (jeton INTERNE) ou le corps —
 *  ce qui couvre déjà ce cas pour ces deux routes précises, mais pas pour
 *  les routes authentifiées ci-dessous, où le slug est dans le jeton CLIENT
 *  (secret et forme différents du jeton interne, que le middleware générique
 *  ne sait pas décoder). */
async function withEstablishment<T>(
  slug: string | undefined | null,
  fn: () => Promise<T>
): Promise<T> {
  const pool = await getPool(slug);
  return establishmentContext.run({ pool, slug: slug ?? '' }, fn);
}

/** Même rôle que ci-dessus, mais pour les routes déjà authentifiées : décode
 *  le jeton client (pur, sans accès base) pour en tirer `est` AVANT de
 *  vérifier la session — la vérification de session elle-même doit déjà
 *  s'exécuter sur le bon pool. */
async function withClientToken<T>(token: string, fn: (token: string) => Promise<T>): Promise<T> {
  const payload = await verifyClientToken(token, { allowExpired: true });
  return withEstablishment(payload?.est, () => fn(token));
}

@Controller('api/v1/client')
export class ClientPortalController {
  private async requireSession(authorization?: string) {
    const session = await service.authenticate(bearer(authorization));
    if (!session) throw new AuthError('unauthorized', 'Session client expirée.');
    return session;
  }

  @Post('auth/request')
  async request(@Body() body: { phone?: string; est?: string }) {
    const phone = (body.phone ?? '').trim();
    if (!phone) throw new AuthError('invalid_credentials', 'Téléphone requis.', 400);
    return withEstablishment(body.est, () => service.requestOtp(phone));
  }

  @Post('auth/verify')
  async verify(@Body() body: { phone?: string; code?: string; est?: string }, @Req() req: Request) {
    const phone = (body.phone ?? '').trim();
    const code = (body.code ?? '').trim();
    if (!phone || !code)
      throw new AuthError('invalid_credentials', 'Téléphone et code requis.', 400);
    return withEstablishment(body.est, () =>
      service.verifyOtp(phone, code, {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      })
    );
  }

  @Post('auth/refresh')
  async refresh(@Headers('authorization') authorization: string | undefined, @Req() req: Request) {
    const renewed = await withClientToken(bearer(authorization), token =>
      service.refresh(token, {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      })
    );
    if (!renewed) throw new AuthError('unauthorized', 'Session client expirée.');
    return renewed;
  }

  @Post('auth/logout')
  async logout(@Headers('authorization') authorization?: string) {
    return withClientToken(bearer(authorization), async token => {
      const session = await this.requireSession(`Bearer ${token}`);
      await service.logout(session.jti);
      return { ok: true };
    });
  }

  @Post('auth/logout-all')
  async logoutAll(@Headers('authorization') authorization?: string) {
    return withClientToken(bearer(authorization), async token => {
      const session = await this.requireSession(`Bearer ${token}`);
      const revoked = await service.logoutAll(session.cid);
      return { ok: true, revoked };
    });
  }

  // Phase 7 (fin-B1) : catalogue des produits souscriptibles en ligne.
  @Get('products')
  async products(@Headers('authorization') authorization?: string) {
    return withClientToken(bearer(authorization), async token => {
      await this.requireSession(`Bearer ${token}`);
      return { products: await service.catalogue() };
    });
  }

  // Phase 7 (fin-B4) : dépôt de demande de crédit par le client lui-même.
  @Post('applications')
  async submitApplication(
    @Body() body: Record<string, unknown>,
    @Headers('authorization') authorization?: string
  ) {
    return withClientToken(bearer(authorization), async token => {
      const session = await this.requireSession(`Bearer ${token}`);
      if (
        typeof body.productId !== 'string' ||
        typeof body.amount !== 'number' ||
        typeof body.duration !== 'number' ||
        typeof body.consentVersion !== 'string' ||
        !body.consentVersion.trim()
      ) {
        throw new AuthError(
          'invalid_credentials',
          'productId, amount, duration et consentVersion sont requis.',
          400
        );
      }
      const result = await service.applyForCredit(session.cid, {
        productId: body.productId,
        amount: body.amount,
        duration: body.duration,
        consentVersion: body.consentVersion,
      });
      return { application: result };
    });
  }

  // Phase 7 (fin-B6) : dépôt d'une pièce par le client lui-même.
  @Post('documents')
  async uploadDocument(
    @Body() body: Record<string, unknown>,
    @Headers('authorization') authorization?: string
  ) {
    return withClientToken(bearer(authorization), async token => {
      const session = await this.requireSession(`Bearer ${token}`);
      const VALID_TYPES = ['cni', 'passeport', 'justificatif_revenus', 'contrat', 'recu'];
      if (
        typeof body.documentType !== 'string' ||
        !VALID_TYPES.includes(body.documentType) ||
        typeof body.storageRef !== 'string' ||
        !body.storageRef.trim() ||
        typeof body.mimeType !== 'string' ||
        typeof body.sizeBytes !== 'number'
      ) {
        throw new AuthError(
          'invalid_credentials',
          'documentType, storageRef, mimeType et sizeBytes sont requis.',
          400
        );
      }
      const result = await service.uploadDocument(session.cid, {
        documentType: body.documentType as
          'cni' | 'passeport' | 'justificatif_revenus' | 'contrat' | 'recu',
        storageRef: body.storageRef,
        mimeType: body.mimeType,
        sizeBytes: body.sizeBytes,
        validUntil: typeof body.validUntil === 'string' ? body.validUntil : undefined,
      });
      return { document: result };
    });
  }

  @Get('me')
  async me(@Headers('authorization') authorization?: string) {
    return withClientToken(bearer(authorization), async token => {
      const session = await this.requireSession(`Bearer ${token}`);
      return service.portfolio(session.cid);
    });
  }

  // Phase 7 (fin-B8) : modification du profil — nom/e-mail libres.
  @Patch('me')
  async updateProfile(
    @Body() body: Record<string, unknown>,
    @Headers('authorization') authorization?: string
  ) {
    return withClientToken(bearer(authorization), async token => {
      const session = await this.requireSession(`Bearer ${token}`);
      return service.updateProfile(session.cid, {
        firstName: typeof body.firstName === 'string' ? body.firstName : undefined,
        lastName: typeof body.lastName === 'string' ? body.lastName : undefined,
        email: typeof body.email === 'string' ? body.email : undefined,
      });
    });
  }

  // Phase 7 (fin-B8) : changement de numéro — nouvelle vérification OTP du
  // NOUVEAU numéro avant application.
  @Post('me/phone/request')
  async requestPhoneChange(
    @Body() body: { phone?: string },
    @Headers('authorization') authorization?: string
  ) {
    return withClientToken(bearer(authorization), async token => {
      const session = await this.requireSession(`Bearer ${token}`);
      if (!body.phone) throw new AuthError('invalid_credentials', 'phone est requis.', 400);
      return service.requestPhoneChange(session.cid, body.phone);
    });
  }

  @HttpCode(200)
  @Post('me/phone/confirm')
  async confirmPhoneChange(
    @Body() body: { phone?: string; code?: string },
    @Headers('authorization') authorization?: string
  ) {
    return withClientToken(bearer(authorization), async token => {
      const session = await this.requireSession(`Bearer ${token}`);
      if (!body.phone || !body.code) {
        throw new AuthError('invalid_credentials', 'phone et code sont requis.', 400);
      }
      return service.confirmPhoneChange(session.cid, body.phone, body.code);
    });
  }

  // RGPD portabilité (phase 6) — export de toutes les données personnelles
  // détenues sur le client connecté.
  @Get('me/export')
  async meExport(@Headers('authorization') authorization?: string) {
    return withClientToken(bearer(authorization), async token => {
      const session = await this.requireSession(`Bearer ${token}`);
      return service.exportData(session.cid);
    });
  }
}
