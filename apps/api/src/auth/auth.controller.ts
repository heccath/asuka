// Controller Auth (SP21, ADR-006) — reproduit routes/auth.ts :
//   POST /api/v1/auth/login      (public, limiteur 10/min) ;
//   POST /api/v1/auth/otp/verify (public, limiteur 10/min) ;
//   POST /api/v1/auth/logout     (jeton requis) ;
//   POST /api/v1/auth/otp/request (limiteur 10/min, jeton requis).
// Les 3 premiers 400 « single-key » ({ error: '<message>' }) et le 204 logout
// sont reproduits à l'identique via @Res() (contrat historique inchangé).
// Le limiteur strict (10/min) est monté dans main.ts (middleware transverse,
// mêmes chemins que l'ancien routes/auth.ts — logout exclu).
import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Request, Response } from 'express';

import { getDb } from '../db/context.js';
import { users } from '../db/schema.js';

import { AuthError } from './errors.js';
import {
  acceptInvite,
  completeLoginWithOtp,
  forgotPassword,
  login,
  logout,
  requestOtp,
  resetPassword,
  startImpersonation,
  stopImpersonation,
  verifyInvite,
  verifyOtp,
} from './service.js';

function stringParam(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

interface LoginBody {
  identifier?: unknown;
  password?: unknown;
  /** Slug de l'IMF (PLAN-P4-connexion) — requis en multi-IMF, ignoré sinon.
   *  Lu directement par establishmentMiddleware (avant ce contrôleur) : ce
   *  champ documente la forme attendue, il n'est pas relu ici. */
  est?: unknown;
}

interface OtpBody {
  identifier?: unknown;
  purpose?: unknown;
  code?: unknown;
  est?: unknown;
}

interface ResetBody {
  identifier?: unknown;
  otpCode?: unknown;
  newPassword?: unknown;
}

interface InviteBody {
  token?: unknown;
  password?: unknown;
}

@Controller('api/v1/auth')
export class AuthController {
  @Post('login')
  async loginHandler(
    @Req() req: Request,
    @Body() body: LoginBody,
    @Res() res: Response
  ): Promise<void> {
    const { identifier, password } = body;
    if (!stringParam(identifier) || !stringParam(password)) {
      res.status(400).json({ error: 'identifier et password sont requis.' });
      return;
    }
    const result = await login(
      identifier.trim(),
      password,
      req.ip ?? null,
      req.header('user-agent') ?? null
    );
    res.json(result);
  }

  @Post('otp/verify')
  async verifyHandler(
    @Req() req: Request,
    @Body() body: OtpBody,
    @Res() res: Response
  ): Promise<void> {
    const { identifier, purpose, code } = body;
    if (!stringParam(purpose) || !stringParam(code)) {
      res.status(400).json({ error: 'purpose et code sont requis.' });
      return;
    }
    if (stringParam(identifier)) {
      // Seconde étape du login MFA (public — pas encore de tenant).
      const result = await completeLoginWithOtp(
        identifier.trim(),
        code,
        req.ip ?? null,
        req.header('user-agent') ?? null
      );
      res.json(result);
      return;
    }
    // Vérification d'OTP pour action sensible (utilisateur authentifié).
    if (!req.auth) {
      throw new AuthError('unauthorized', 'Jeton manquant.');
    }
    await verifyOtp(req.auth.sub, purpose, code);
    res.json({ verified: true });
  }

  @Post('logout')
  async logoutHandler(@Req() req: Request, @Res() res: Response): Promise<void> {
    await logout(req.auth?.jti ?? '');
    res.status(204).end();
  }

  // Impersonation (migration 0036) : ouverture d'une session « en tant que ».
  // Le jeton renvoyé porte les claims de la cible (sub/tid/sid/lvl) + imp
  // (acteur réel) — chaque action est tracée dans audit_log.impersonated_by.
  @Post('impersonate')
  async impersonateHandler(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) {
      throw new AuthError('unauthorized', 'Jeton manquant.');
    }
    const targetId = typeof body.targetId === 'string' ? body.targetId : '';
    const motif = typeof body.motif === 'string' ? body.motif : '';
    if (!targetId) {
      throw new AuthError('impersonation_target_required', 'targetId est requis.', 400);
    }
    const result = await startImpersonation(
      req.auth.sub,
      targetId,
      motif,
      req.ip ?? null,
      req.header('user-agent') ?? null
    );
    return { ...result, impersonatedBy: req.auth.sub };
  }

  // Fin de la session d'impersonation courante (le jeton porté par l'appelant
  // est celui de la cible — sub = cible, imp = acteur).
  @Post('impersonate/stop')
  async impersonateStopHandler(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) {
      throw new AuthError('unauthorized', 'Jeton manquant.');
    }
    if (!req.auth.imp) {
      throw new AuthError(
        'impersonation_not_active',
        "Aucune session d'impersonation active.",
        400
      );
    }
    await stopImpersonation(req.auth.imp, req.auth.sub, req.auth.jti);
    return { stopped: true };
  }

  @Post('otp/request')
  async requestHandler(
    @Req() req: Request,
    @Body() body: OtpBody,
    @Res() res: Response
  ): Promise<void> {
    const { purpose } = body;
    if (!stringParam(purpose)) {
      res.status(400).json({ error: 'purpose est requis.' });
      return;
    }
    if (!req.auth) {
      throw new AuthError('unauthorized', 'Jeton manquant.');
    }
    // Récipient du code : coordonnées de l'utilisateur courant (requête scopée
    // RLS dans la transaction de la requête — sa propre ligne est visible).
    const db = getDb();
    const rows = await db
      .select({ phone: users.phone, email: users.email })
      .from(users)
      .where(eq(users.id, req.auth.sub))
      .limit(1);
    const recipient = rows[0]?.phone ?? rows[0]?.email ?? 'utilisateur';
    const result = await requestOtp(req.auth.sub, purpose, recipient);
    res.json(result);
  }

  // « Mot de passe oublié » (public) — émet un OTP de réinitialisation.
  @Post('forgot-password')
  async forgotHandler(
    @Req() req: Request,
    @Body() body: LoginBody,
    @Res() res: Response
  ): Promise<void> {
    void req;
    const { identifier } = body;
    if (!stringParam(identifier)) {
      res.status(400).json({ error: 'identifier est requis.' });
      return;
    }
    const result = await forgotPassword(identifier.trim());
    res.json(result);
  }

  // Réinitialisation du mot de passe (public) — OTP + nouveau mot de passe.
  @Post('reset-password')
  async resetHandler(
    @Req() req: Request,
    @Body() body: ResetBody,
    @Res() res: Response
  ): Promise<void> {
    void req;
    const { identifier, otpCode, newPassword } = body;
    if (!stringParam(identifier) || !stringParam(otpCode) || !stringParam(newPassword)) {
      res.status(400).json({ error: 'identifier, otpCode et newPassword sont requis.' });
      return;
    }
    await resetPassword(identifier.trim(), otpCode, newPassword);
    res.json({ reset: true });
  }

  // Vérification d'un token d'invitation (public).
  @Get('invite/verify')
  async inviteVerifyHandler(@Req() req: Request, @Res() res: Response): Promise<void> {
    void req;
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!token) {
      res.status(400).json({ error: 'token est requis.' });
      return;
    }
    const info = await verifyInvite(token);
    res.json(info);
  }

  // Acceptation d'une invitation : token + nouveau mot de passe (public).
  @Post('invite/accept')
  async inviteAcceptHandler(
    @Req() req: Request,
    @Body() body: InviteBody,
    @Res() res: Response
  ): Promise<void> {
    void req;
    const { token, password } = body;
    if (!stringParam(token) || !stringParam(password)) {
      res.status(400).json({ error: 'token et password sont requis.' });
      return;
    }
    await acceptInvite(token, password);
    res.json({ accepted: true });
  }
}
