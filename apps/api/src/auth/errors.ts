// Erreurs métier du socle d'authentification (SP1-T3).
// Chaque code est mappé sur un statut HTTP explicite (ex. 423 = verrouillage).
export type AuthErrorCode =
  | 'invalid_credentials'
  | 'account_locked'
  | 'account_inactive'
  | 'account_pending_approval'
  | 'otp_invalid'
  | 'otp_expired'
  | 'otp_attempts_exceeded'
  | 'reset_failed'
  | 'weak_password'
  | 'unauthorized'
  | 'invite_invalid'
  | 'invite_expired'
  | 'impersonation_motif_required'
  | 'impersonation_target_required'
  | 'impersonation_failed'
  | 'impersonation_forbidden'
  | 'impersonation_not_active';

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly status: number;

  constructor(code: AuthErrorCode, message: string, status = 401) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}
