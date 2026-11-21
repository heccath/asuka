// Entretien périodique de la base (docs/plan-finalisation.md A5).
//
// - `client_otps` : aucun job ne les purgeait, chaque demande de code laissait une
//   ligne à vie (plan-conformite.md V-01, aggravant). On garde 24 h : bien plus
//   que la fenêtre de comptage des tentatives (15 min).
// - `client_sessions` : les sessions échues ou révoquées servent de trace ; on les
//   garde 90 jours puis on les supprime.
//
// La tâche tourne dans le processus de l'API (pas de planificateur externe dans
// le dépôt). Un verrou consultatif PostgreSQL garantit qu'une seule instance
// exécute l'entretien à un instant donné quand plusieurs API tournent.
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { pool } from '../db/client.js';

/** Clé du verrou consultatif (valeur arbitraire, propre à cette tâche). */
const ADVISORY_LOCK_KEY = 7_315_020_001;

export const OTP_RETENTION_HOURS = 24;
export const SESSION_RETENTION_DAYS = 90;

export interface MaintenanceResult {
  /** `false` si une autre instance détenait déjà le verrou. */
  ran: boolean;
  otpsDeleted: number;
  sessionsDeleted: number;
}

export async function runMaintenance(): Promise<MaintenanceResult> {
  const conn = await pool.connect();
  try {
    const lock = await conn.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_lock($1) AS locked`,
      [ADVISORY_LOCK_KEY]
    );
    if (!lock.rows[0].locked) return { ran: false, otpsDeleted: 0, sessionsDeleted: 0 };
    try {
      const otps = await conn.query(
        `DELETE FROM client_otps WHERE created_at < now() - make_interval(hours => $1)`,
        [OTP_RETENTION_HOURS]
      );
      const sessions = await conn.query(
        `DELETE FROM client_sessions
          WHERE COALESCE(revoked_at, expires_at) < now() - make_interval(days => $1)`,
        [SESSION_RETENTION_DAYS]
      );
      return {
        ran: true,
        otpsDeleted: otps.rowCount ?? 0,
        sessionsDeleted: sessions.rowCount ?? 0,
      };
    } finally {
      await conn.query(`SELECT pg_advisory_unlock($1)`, [ADVISORY_LOCK_KEY]);
    }
  } finally {
    conn.release();
  }
}

@Injectable()
export class MaintenanceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MaintenanceService.name);
  private timer: NodeJS.Timeout | null = null;

  onModuleInit(): void {
    // Jamais de minuteur pendant les tests (et désactivable : MAINTENANCE_DISABLED=1).
    if (process.env.NODE_ENV === 'test' || process.env.MAINTENANCE_DISABLED === '1') return;
    const every = Number(process.env.MAINTENANCE_INTERVAL_MS) || 60 * 60 * 1000;
    const tick = () => {
      runMaintenance()
        .then(r => {
          if (r.ran && (r.otpsDeleted > 0 || r.sessionsDeleted > 0)) {
            this.logger.log(
              `Entretien : ${r.otpsDeleted} code(s) OTP et ${r.sessionsDeleted} session(s) clientes purgés.`
            );
          }
        })
        .catch((err: unknown) => {
          this.logger.error(
            `Entretien en échec : ${err instanceof Error ? err.message : String(err)}`
          );
        });
    };
    // Premier passage peu après le démarrage, puis à intervalle régulier.
    setTimeout(tick, 30_000).unref();
    this.timer = setInterval(tick, every);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
