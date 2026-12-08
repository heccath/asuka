// Service d'authentification (SP1-T3 — security.md §2) :
//  - login, OTP, sessions, impersonation, password reset, invitation.
// Le login a lieu AVANT la pose du tenant — Prisma est utilisé avec
// $queryRaw/$executeRaw pour les SQL functions SECURITY DEFINER.
import { normalizePhone } from '../common/phone.js';
import { getPrisma } from '../db/context.js';
import { getRequestPool } from '../db/establishment-context.js';
import { pgErrorCode, pgErrorMessage } from '../db/pg-errors.js';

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

/** Identifiant de connexion canonique : un email reste tel quel, un numéro est
 *  ramené au format E.164 (les téléphones sont stockés normalisés, migration 0066). */
function canonicalIdentifier(identifier: string): string {
  const trimmed = identifier.trim();
  if (trimmed.includes('@')) return trimmed;
  return normalizePhone(trimmed) ?? trimmed;
}

async function findUser(identifier: string): Promise<AuthUser | null> {
  const res = await getRequestPool().query<UserRow>('SELECT * FROM app_auth_find_user($1)', [
    canonicalIdentifier(identifier),
  ]);
  const r = res.rows[0];
  if (!r) return null;
  return {
    id: r.id,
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
  userId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  terminal: string | null
): Promise<void> {
  const prisma = getPrisma();
  // Migration 0053 : app_audit() n'a plus de paramètre tenant (audit_log
  // n'a plus de tenant_id). La structure n'y est pas journalisée.
  await prisma.$executeRaw`SELECT app_audit(${userId}::uuid, ${action}::varchar, ${entityType}::varchar, ${entityId}::uuid, ${terminal}::text)`;
}

async function recordFailure(userId: string): Promise<Date | null> {
  const prisma = getPrisma();
  const rows = await prisma.$queryRaw<
    { locked_until: Date | null }[]
  >`SELECT app_auth_record_failure(${userId}::uuid) AS locked_until`;
  return rows[0]?.locked_until ?? null;
}

async function issueOtp(userId: string, recipient: string, purpose: string): Promise<void> {
  const prisma = getPrisma();
  const code = generateOtpCode();
  await prisma.$executeRaw`INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at) VALUES (${userId}::uuid, ${purpose}, ${hashOtpCode(code)}, now() + make_interval(secs => ${OTP_TTL_SECONDS}))`;
  await getOtpSender().send({ recipient, purpose, code });
  await audit(userId, `otp.issued.${purpose}`, 'user', userId, null);
}

export type LoginResult =
  | {
      token: string;
      expiresIn: number;
      user: {
        id: string;

        structureId: string | null;
        email: string | null;
        phone: string | null;
        firstName?: string | null;
        lastName?: string | null;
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
    structureId: user.structureId,
    level: user.level,
    jti: session.jti,
  });
  const prisma = getPrisma();
  await prisma.$executeRaw`SELECT app_auth_record_success(${user.id}::uuid)`;
  await audit(user.id, 'auth.login_ok', 'user', user.id, terminal);
  return {
    token,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    user: {
      id: user.id,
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
    await verifyPassword(password, await getDummyHash());
    await audit(null, 'auth.login_failed', 'user', null, terminal);
    throw new AuthError('invalid_credentials', 'Identifiants invalides.');
  }
  if (user.status === 'en_attente') {
    // BUG-3-002 : compte créé mais pas encore approuvé — message dédié.
    await audit(user.id, 'auth.login_failed', 'user', user.id, terminal);
    throw new AuthError(
      'account_pending_approval',
      "Compte en attente d'approbation par un administrateur.",
      403
    );
  }
  if (user.status !== 'actif') {
    await audit(user.id, 'auth.login_failed', 'user', user.id, terminal);
    throw new AuthError('account_inactive', 'Compte inactif. Contactez votre administrateur.');
  }
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    await audit(user.id, 'auth.login_locked', 'user', user.id, terminal);
    throw new AuthError('account_locked', 'Compte verrouillé. Réessayez plus tard.', 423);
  }

  const passwordOk = await verifyPassword(password, user.passwordHash);
  if (!passwordOk) {
    const lockedUntil = await recordFailure(user.id);
    await audit(user.id, 'auth.login_failed', 'user', user.id, terminal);
    if (lockedUntil) {
      throw new AuthError('account_locked', 'Compte verrouillé. Réessayez plus tard.', 423);
    }
    throw new AuthError('invalid_credentials', 'Identifiants invalides.');
  }

  if (user.mfaEnabled) {
    await issueOtp(user.id, user.phone ?? user.email ?? 'utilisateur', 'login');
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
    await verifyPassword(code, await getDummyHash());
    throw new AuthError('invalid_credentials', 'Identifiants invalides.');
  }
  if (user.status === 'en_attente') {
    throw new AuthError(
      'account_pending_approval',
      "Compte en attente d'approbation par un administrateur.",
      403
    );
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
  recipient: string
): Promise<{ expiresIn: number }> {
  await issueOtp(userId, recipient, purpose);
  return { expiresIn: OTP_TTL_SECONDS };
}

/** Vérifie un code OTP (consomme le code : verified_at). */
export async function verifyOtp(userId: string, purpose: string, code: string): Promise<boolean> {
  const prisma = getPrisma();
  const rows = await prisma.$queryRaw<
    { id: string; code_hash: string; attempts: number }[]
  >`SELECT id, code_hash, attempts FROM otp_codes WHERE user_id = ${userId}::uuid AND purpose = ${purpose} AND verified_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1`;
  const row = rows[0];
  if (!row) {
    throw new AuthError('otp_expired', 'Code expiré ou absent. Demandez un nouveau code.', 400);
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    await prisma.$executeRaw`UPDATE otp_codes SET verified_at = now() WHERE id = ${row.id}::uuid`;
    throw new AuthError(
      'otp_attempts_exceeded',
      'Trop de tentatives. Demandez un nouveau code.',
      400
    );
  }
  if (hashOtpCode(code) !== row.code_hash) {
    await prisma.$executeRaw`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ${row.id}::uuid`;
    throw new AuthError('otp_invalid', 'Code incorrect.', 400);
  }
  await prisma.$executeRaw`UPDATE otp_codes SET verified_at = now() WHERE id = ${row.id}::uuid`;
  return true;
}

/** Déconnexion : révoque la session du jeton courant. */
export async function logout(jti: string): Promise<void> {
  await revokeSession(jti);
}

export interface ImpersonationTarget {
  user_id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  level: string;
  structure_id: string | null;
  structure_name: string | null;
  role_codes: string[];
}

/** Ouvre une session d'impersonation (migration 0036). */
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
  const prisma = getPrisma();
  const rows = await prisma.$queryRaw<
    ImpersonationTarget[]
  >`SELECT user_id, email, first_name, last_name, level, structure_id, structure_name, role_codes FROM app_auth_start_impersonation(${operatorId}::uuid, ${targetId}::uuid, ${motif.trim()})`.catch(
    (err: unknown) => {
      // La fonction SQL lève des `RAISE EXCEPTION … ERRCODE='22023'` pour les
      // refus métier (motif vide, auto-impersonation, cible inactive,
      // compte introuvable) et `42501` pour un acteur non administrateur.
      //
      // Sans cette traduction, Prisma renvoie une `P2010` brute que le filtre
      // d'exceptions transforme en 500 « Erreur interne. » : l'admin cliquait
      // sur « Se connecter » et obtenait un 500 au lieu du motif du refus.
      const sqlstate = pgErrorCode(err);
      if (sqlstate === '42501') {
        throw new AuthError(
          'impersonation_forbidden',
          "Seul un administrateur de l'opérateur peut ouvrir une session d'impersonation.",
          403
        );
      }
      if (sqlstate === '22023') {
        throw new AuthError(
          'impersonation_failed',
          pgErrorMessage(err) ?? "Impossible d'ouvrir la session d'impersonation.",
          400
        );
      }
      throw err;
    }
  );
  const target = rows[0];
  if (!target) {
    throw new AuthError(
      'impersonation_failed',
      "Impossible d'ouvrir la session d'impersonation.",
      400
    );
  }

  const session = await createSession(target.user_id, terminal, userAgent, operatorId);
  const token = await signAccessToken({
    userId: target.user_id,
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
      structureId: target.structure_id,
      email: target.email,
      phone: null,
      firstName: target.first_name,
      lastName: target.last_name,
      level: target.level,
      status: 'actif',
      mfaEnabled: false,
    },
  };
}

/** Clôture la session d'impersonation courante. */
export async function stopImpersonation(
  operatorId: string,
  targetId: string,
  jti: string
): Promise<void> {
  const prisma = getPrisma();
  await prisma.$executeRaw`SELECT app_auth_stop_impersonation(${operatorId}::uuid, ${targetId}::uuid, ${jti})`;
}

/**
 * « Mot de passe oublié » : émet un OTP purpose 'reset_password'.
 */
export async function forgotPassword(identifier: string): Promise<{ expiresIn: number }> {
  const user = await findUser(identifier);
  if (user && user.status === 'actif') {
    const recipient = user.email ?? user.phone ?? identifier;
    return requestOtp(user.id, 'reset_password', recipient);
  }
  return { expiresIn: OTP_TTL_SECONDS };
}

const PASSWORD_POLICY = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

/**
 * Réinitialisation du mot de passe (OTP vérifié).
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
  const prisma = getPrisma();
  await prisma.$executeRaw`SELECT app_auth_reset_password(${user.id}::uuid, ${hash}, NULL::uuid)`;
}

// ---------------------------------------------------------------------------
// Invitation
// ---------------------------------------------------------------------------

export interface InviteInfo {
  valid: boolean;
  email: string | null;
  expiresAt: string | null;
}

export async function verifyInvite(token: string): Promise<InviteInfo> {
  const prisma = getPrisma();
  const rows = await prisma.$queryRaw<
    { email: string; invite_expires_at: string | null }[]
  >`SELECT email, invite_expires_at FROM users WHERE invite_token = ${token} AND deleted_at IS NULL LIMIT 1`;
  if (rows.length === 0) {
    return { valid: false, email: null, expiresAt: null };
  }
  const row = rows[0];
  if (row.invite_expires_at && new Date(row.invite_expires_at) < new Date()) {
    return { valid: false, email: null, expiresAt: null };
  }
  return {
    valid: true,
    email: row.email,
    expiresAt: row.invite_expires_at ? new Date(row.invite_expires_at).toISOString() : null,
  };
}

export async function acceptInvite(token: string, newPassword: string): Promise<void> {
  if (!PASSWORD_POLICY.test(newPassword)) {
    throw new AuthError(
      'weak_password',
      'Le mot de passe doit contenir au moins 8 caractères, une majuscule, une minuscule et un chiffre.',
      400
    );
  }
  const prisma = getPrisma();
  const rows = await prisma.$queryRaw<
    { id: string; invite_expires_at: string | null }[]
  >`SELECT id, invite_expires_at FROM users WHERE invite_token = ${token} AND deleted_at IS NULL LIMIT 1`;
  if (rows.length === 0) {
    throw new AuthError('invite_invalid', "Lien d'invitation invalide ou déjà utilisé.", 400);
  }
  const user = rows[0];
  if (user.invite_expires_at && new Date(user.invite_expires_at) < new Date()) {
    throw new AuthError(
      'invite_expired',
      "Lien d'invitation expiré. Demandez une nouvelle invitation.",
      400
    );
  }
  const hash = await hashPassword(newPassword);
  await prisma.$executeRaw`UPDATE users SET password_hash = ${hash}, invite_token = NULL, invite_expires_at = NULL, updated_at = now() WHERE id = ${user.id}`;
  await prisma.$executeRaw`DELETE FROM user_sessions WHERE user_id = ${user.id}::uuid`;
  await prisma.$executeRaw`SELECT app_audit(${user.id}::uuid, 'user.invite_accepted', 'users', ${user.id}::uuid, NULL)`;
}
