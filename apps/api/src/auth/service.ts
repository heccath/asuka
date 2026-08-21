// Service d'authentification (SP1-T3 — security.md §2) :
//  - login : identification par email/téléphone + mot de passe (bcrypt), avec
//    verrouillage après échecs répétés et trace d'audit (audit_log) ;
//  - OTP (security.md §8.1) : émission/vérification pour le login (mfa_enabled)
//    et pour les actions sensibles (appelé ensuite par les services métier) ;
//  - sessions : émission (user_sessions), révocation (logout / déconnexion).
//
// Les requêtes passent par le pool applicatif (rôle asuka_app) et par des
// fonctions SECURITY DEFINER (0003_auth) : le login a lieu AVANT la pose du
// tenant — le RLS empêcherait de retrouver l'utilisateur par identifiant.
import { pool } from '../db/client.js';

import { AuthError } from './errors.js';
import {
  generateOtpCode,
  getOtpSender,
  hashOtpCode,
  OTP_MAX_ATTEMPTS,
  OTP_TTL_SECONDS,
} from './otp.js';
import { getDummyHash, hashPassword, verifyPassword } from './password.js';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  createSession,
  revokeSession,
  signAccessToken,
} from './tokens.js';

// Verrouillage : 5 échecs → 15 min — constants DANS la migration 0003_auth.sql
// (app_auth_record_failure). MAX_FAILED_ATTEMPTS sert aussi aux tests.
export const MAX_FAILED_ATTEMPTS = 5;

export interface AuthUser {
  id: string;
  tenantId: string | null;
  structureId: string | null;
  level: string;
  email: string | null;
  phone: string | null;
  passwordHash: string;
  status: string;
  mfaEnabled: boolean;
  failedAttempts: number;
  lockedUntil: Date | null;
}

interface UserRow {
  id: string;
  tenant_id: string | null;
  structure_id: string | null;
  level: string;
  email: string | null;
  phone: string | null;
  password_hash: string;
  status: string;
  mfa_enabled: boolean;
  failed_attempts: number;
  locked_until: Date | null;
}

async function findUser(identifier: string): Promise<AuthUser | null> {
  const res = await pool.query<UserRow>('SELECT * FROM app_auth_find_user($1)', [identifier]);
  const r = res.rows[0];
  if (!r) return null;
  return {
    id: r.id,
    tenantId: r.tenant_id,
    structureId: r.structure_id,
    level: r.level,
    email: r.email,
    phone: r.phone,
    passwordHash: r.password_hash,
    status: r.status,
    mfaEnabled: r.mfa_enabled,
    failedAttempts: r.failed_attempts,
    lockedUntil: r.locked_until,
  };
}

async function audit(
  tenantId: string | null,
  userId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  terminal: string | null,
  structureId: string | null = null
): Promise<void> {
  await pool.query(
    `SELECT app_audit($1::uuid, $2::uuid, $3::varchar, $4::varchar, $5::uuid, $6::text, $7::uuid)`,
    [tenantId, userId, action, entityType, entityId, terminal, structureId]
  );
}

async function recordFailure(userId: string): Promise<Date | null> {
  const res = await pool.query<{ locked_until: Date | null }>(
    'SELECT app_auth_record_failure($1::uuid) AS locked_until',
    [userId]
  );
  return res.rows[0]?.locked_until ?? null;
}

async function issueOtp(
  userId: string,
  recipient: string,
  purpose: string,
  tenantId: string | null
): Promise<void> {
  const code = generateOtpCode();
  await pool.query(
    `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
     VALUES ($1::uuid, $2, $3, now() + make_interval(secs => $4))`,
    [userId, purpose, hashOtpCode(code), OTP_TTL_SECONDS]
  );
  await getOtpSender().send({ recipient, purpose, code });
  await audit(tenantId, userId, `otp.issued.${purpose}`, 'user', userId, null);
}

export type LoginResult =
  | {
      token: string;
      expiresIn: number;
      user: {
        id: string;
        tenantId: string | null;
        structureId: string | null;
        email: string | null;
        phone: string | null;
        level: string;
        status: string;
        mfaEnabled: boolean;
      };
    }
  | { requiresOtp: true; expiresIn: number; delivery: 'sms' };

async function issueTokens(
  user: AuthUser,
  terminal: string | null,
  userAgent: string | null
): Promise<Exclude<LoginResult, { requiresOtp: true }>> {
  const session = await createSession(user.id, terminal, userAgent);
  const token = await signAccessToken({
    userId: user.id,
    tenantId: user.tenantId,
    structureId: user.structureId,
    level: user.level,
    jti: session.jti,
  });
  await pool.query('SELECT app_auth_record_success($1::uuid)', [user.id]);
  await audit(user.tenantId, user.id, 'auth.login_ok', 'user', user.id, terminal, user.structureId);
  return {
    token,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    user: {
      id: user.id,
      tenantId: user.tenantId,
      structureId: user.structureId,
      email: user.email,
      phone: user.phone,
      level: user.level,
      status: user.status,
      mfaEnabled: user.mfaEnabled,
    },
  };
}

/** Connexion : identifiant (email ou téléphone) + mot de passe. */
export async function login(
  identifier: string,
  password: string,
  terminal: string | null,
  userAgent: string | null = null
): Promise<LoginResult> {
  const user = await findUser(identifier);
  if (!user) {
    // bcrypt « leurre » : même temps de réponse que pour un mauvais mot de passe
    await verifyPassword(password, await getDummyHash());
    await audit(null, null, 'auth.login_failed', 'user', null, terminal);
    throw new AuthError('invalid_credentials', 'Identifiants invalides.');
  }
  if (user.status !== 'actif') {
    await audit(
      user.tenantId,
      user.id,
      'auth.login_failed',
      'user',
      user.id,
      terminal,
      user.structureId
    );
    throw new AuthError('account_inactive', 'Compte inactif. Contactez votre administrateur.');
  }
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    await audit(
      user.tenantId,
      user.id,
      'auth.login_locked',
      'user',
      user.id,
      terminal,
      user.structureId
    );
    throw new AuthError('account_locked', 'Compte verrouillé. Réessayez plus tard.', 423);
  }

  const passwordOk = await verifyPassword(password, user.passwordHash);
  if (!passwordOk) {
    const lockedUntil = await recordFailure(user.id);
    await audit(
      user.tenantId,
      user.id,
      'auth.login_failed',
      'user',
      user.id,
      terminal,
      user.structureId
    );
    if (lockedUntil) {
      throw new AuthError('account_locked', 'Compte verrouillé. Réessayez plus tard.', 423);
    }
    throw new AuthError('invalid_credentials', 'Identifiants invalides.');
  }

  if (user.mfaEnabled) {
    // Login en 2 temps : un OTP 'login' est émis ; le jeton n'est délivré
    // qu'après vérification (completeLoginWithOtp).
    await issueOtp(user.id, user.phone ?? user.email ?? 'utilisateur', 'login', user.tenantId);
    return { requiresOtp: true, expiresIn: OTP_TTL_SECONDS, delivery: 'sms' };
  }
  return issueTokens(user, terminal, userAgent);
}

/** Seconde étape du login MFA : identifiant + code OTP → jeton. */
export async function completeLoginWithOtp(
  identifier: string,
  code: string,
  terminal: string | null,
  userAgent: string | null = null
): Promise<Exclude<LoginResult, { requiresOtp: true }>> {
  const user = await findUser(identifier);
  if (!user) {
    // bcrypt « leurre » : même temps de réponse que pour un code invalide
    await verifyPassword(code, await getDummyHash());
    throw new AuthError('invalid_credentials', 'Identifiants invalides.');
  }
  if (user.status !== 'actif') {
    throw new AuthError('account_inactive', 'Compte inactif. Contactez votre administrateur.');
  }
  await verifyOtp(user.id, 'login', code);
  return issueTokens(user, terminal, userAgent);
}

/** Demande un OTP pour une action sensible (utilisateur authentifié). */
export async function requestOtp(
  userId: string,
  purpose: string,
  recipient: string,
  tenantId: string | null
): Promise<{ expiresIn: number }> {
  await issueOtp(userId, recipient, purpose, tenantId);
  return { expiresIn: OTP_TTL_SECONDS };
}

/** Vérifie un code OTP (consomme le code : verified_at). */
export async function verifyOtp(userId: string, purpose: string, code: string): Promise<boolean> {
  const res = await pool.query<{ id: string; code_hash: string; attempts: number }>(
    `SELECT id, code_hash, attempts FROM otp_codes
     WHERE user_id = $1::uuid AND purpose = $2 AND verified_at IS NULL AND expires_at > now()
     ORDER BY created_at DESC LIMIT 1`,
    [userId, purpose]
  );
  const row = res.rows[0];
  if (!row) {
    throw new AuthError('otp_expired', 'Code expiré ou absent. Demandez un nouveau code.', 400);
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    await pool.query('UPDATE otp_codes SET verified_at = now() WHERE id = $1::uuid', [row.id]);
    throw new AuthError(
      'otp_attempts_exceeded',
      'Trop de tentatives. Demandez un nouveau code.',
      400
    );
  }
  if (hashOtpCode(code) !== row.code_hash) {
    await pool.query('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1::uuid', [row.id]);
    throw new AuthError('otp_invalid', 'Code incorrect.', 400);
  }
  await pool.query('UPDATE otp_codes SET verified_at = now() WHERE id = $1::uuid', [row.id]);
  return true;
}

/** Déconnexion : révoque la session du jeton courant. */
export async function logout(jti: string): Promise<void> {
  await revokeSession(jti);
}

export interface ImpersonationTarget {
  user_id: string;
  email: string;
  level: string;
  tenant_id: string | null;
  tenant_code: string | null;
  structure_id: string | null;
  structure_name: string | null;
  role_codes: string[];
}

/** Ouvre une session d'impersonation (migration 0036) : l'acteur (system,
 *  super admin plateforme, ou super admin d'un opérateur) agit en tant que la
 *  cible. La validation d'autorisation est faite par la fonction SQL
 *  SECURITY DEFINER ; on signe ensuite un jeton portant les claims de la cible
 *  + imp (acteur réel). */
export async function startImpersonation(
  operatorId: string,
  targetId: string,
  motif: string,
  terminal: string | null,
  userAgent: string | null = null
): Promise<Exclude<LoginResult, { requiresOtp: true }>> {
  if (!motif.trim()) {
    throw new AuthError('impersonation_motif_required', 'Un motif est obligatoire.', 400);
  }
  const res = await pool.query<ImpersonationTarget>(
    `SELECT user_id, email, level, tenant_id, tenant_code, structure_id, structure_name, role_codes
     FROM app_platform_start_impersonation($1::uuid, $2::uuid, $3)`,
    [operatorId, targetId, motif.trim()]
  );
  const target = res.rows[0];
  if (!target) {
    throw new AuthError('impersonation_failed', 'Impossible d\'ouvrir la session d\'impersonation.', 400);
  }

  const session = await createSession(target.user_id, terminal, userAgent, operatorId);
  const token = await signAccessToken({
    userId: target.user_id,
    tenantId: target.tenant_id,
    structureId: target.structure_id,
    level: target.level,
    jti: session.jti,
    impersonatorId: operatorId,
  });

  return {
    token,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    user: {
      id: target.user_id,
      tenantId: target.tenant_id,
      structureId: target.structure_id,
      email: target.email,
      phone: null,
      level: target.level,
      status: 'actif',
      mfaEnabled: false,
    },
  };
}

/** Clôture la session d'impersonation courante (révocation + audit). */
export async function stopImpersonation(
  operatorId: string,
  targetId: string,
  jti: string
): Promise<void> {
  await pool.query(
    `SELECT app_platform_stop_impersonation($1::uuid, $2::uuid, $3)`,
    [operatorId, targetId, jti]
  );
}

/**
 * « Mot de passe oublié » : émet un OTP purpose 'reset_password' si le compte
 * existe et est actif. Réponse volontairement générique (pas d'énumération de
 * comptes, security.md).
 */
export async function forgotPassword(identifier: string): Promise<{ expiresIn: number }> {
  const user = await findUser(identifier);
  if (user && user.status === 'actif') {
    const recipient = user.email ?? user.phone ?? identifier;
    return requestOtp(user.id, 'reset_password', recipient, user.tenantId);
  }
  // Compte inconnu ou désactivé : même forme de réponse.
  return { expiresIn: OTP_TTL_SECONDS };
}

const PASSWORD_POLICY = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

/**
 * Réinitialisation du mot de passe (OTP vérifié) — révocation des sessions et
 * audit via app_auth_reset_password (SECURITY DEFINER, migration 0022).
 */
export async function resetPassword(
  identifier: string,
  otpCode: string,
  newPassword: string
): Promise<void> {
  const user = await findUser(identifier);
  if (!user) {
    throw new AuthError('reset_failed', 'Identifiant inconnu.', 400);
  }
  if (!PASSWORD_POLICY.test(newPassword)) {
    throw new AuthError(
      'weak_password',
      'Le mot de passe doit contenir au moins 8 caractères, une majuscule, une minuscule et un chiffre.',
      400
    );
  }
  await verifyOtp(user.id, 'reset_password', otpCode);
  const hash = await hashPassword(newPassword);
  await pool.query('SELECT app_auth_reset_password($1::uuid, $2, NULL::uuid)', [user.id, hash]);
}

// ---------------------------------------------------------------------------
// Invitation : vérification et acceptation du token d'invitation.
// ---------------------------------------------------------------------------

export interface InviteInfo {
  valid: boolean;
  email: string | null;
  expiresAt: string | null;
}

/**
 * Vérifie un token d'invitation — retourne les infos du compte si le token
 * est valide et non expiré.
 */
export async function verifyInvite(token: string): Promise<InviteInfo> {
  const result = await pool.query<{ email: string; invite_expires_at: string | null }>(
    `SELECT email, invite_expires_at FROM users
     WHERE invite_token = $1 AND deleted_at IS NULL LIMIT 1`,
    [token]
  );
  if (result.rows.length === 0) {
    return { valid: false, email: null, expiresAt: null };
  }
  const row = result.rows[0];
  if (row.invite_expires_at && new Date(row.invite_expires_at) < new Date()) {
    return { valid: false, email: null, expiresAt: null };
  }
  return {
    valid: true,
    email: row.email,
    expiresAt: row.invite_expires_at ? new Date(row.invite_expires_at).toISOString() : null,
  };
}

/**
 * Accepte une invitation : vérifie le token, définit le mot de passe,
 * efface le token d'invitation, révoque les sessions existantes.
 */
export async function acceptInvite(
  token: string,
  newPassword: string
): Promise<void> {
  if (!PASSWORD_POLICY.test(newPassword)) {
    throw new AuthError(
      'weak_password',
      'Le mot de passe doit contenir au moins 8 caractères, une majuscule, une minuscule et un chiffre.',
      400
    );
  }
  const result = await pool.query<{ id: string; invite_expires_at: string | null }>(
    `SELECT id, invite_expires_at FROM users
     WHERE invite_token = $1 AND deleted_at IS NULL LIMIT 1`,
    [token]
  );
  if (result.rows.length === 0) {
    throw new AuthError('invite_invalid', 'Lien d\'invitation invalide ou déjà utilisé.', 400);
  }
  const user = result.rows[0];
  if (user.invite_expires_at && new Date(user.invite_expires_at) < new Date()) {
    throw new AuthError('invite_expired', 'Lien d\'invitation expiré. Demandez une nouvelle invitation.', 400);
  }
  const hash = await hashPassword(newPassword);
  await pool.query(
    `UPDATE users
     SET password_hash = $2, invite_token = NULL, invite_expires_at = NULL, updated_at = now()
     WHERE id = $1`,
    [user.id, hash]
  );
  // Révoquer les sessions existantes (sécurité)
  await pool.query('DELETE FROM user_sessions WHERE user_id = $1', [user.id]);
  // Audit
  await pool.query(
    `SELECT app_audit(NULL::uuid, 'user.invite_accepted', 'users', $1, NULL, NULL, NULL)`,
    [user.id]
  );
}
