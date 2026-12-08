// Entretien périodique de la base (docs/plan-finalisation.md A5).
//
// - `client_otps` : aucun job ne les purgeait, chaque demande de code laissait une
//   ligne à vie (plan-conformite.md V-01, aggravant). On garde 24 h : bien plus
//   que la fenêtre de comptage des tentatives (15 min).
// - `client_sessions` : les sessions échues ou révoquées servent de trace ; on les
//   garde 90 jours puis on les supprime.
// - `clients.relationship_end` (RGPD/LCB-FT, phase 6) : avant cette phase,
//   seule la clôture d'un contentieux le renseignait (collections/litigation.ts) —
//   un client sans aucun produit actif mais jamais passé en contentieux ne
//   voyait jamais sa relation marquée comme terminée. Un client sans compte
//   d'épargne actif, contrat en cours, adhésion tontine active ni demande de
//   crédit en instance est considéré hors relation.
// - Anonymisation à 5 ans (loi 2024-016 art. 33) : passé ce délai après
//   `relationship_end`, les données d'identification du client sont
//   effacées (RGPD droit à l'effacement + fin de l'obligation de
//   conservation LCB-FT). Jamais appliqué à un client sous gel (`aml_status
//   = 'gel'`) : une enquête ou un contentieux en cours prime sur le délai.
//
// La tâche tourne dans le processus de l'API (pas de planificateur externe dans
// le dépôt). Un verrou consultatif PostgreSQL garantit qu'une seule instance
// exécute l'entretien à un instant donné quand plusieurs API tournent.
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Pool } from 'pg';

import { getPool, pool as defaultPool } from '../db/client.js';
import { isMultiImf, listActiveEstablishments } from '../db/establishments.js';

const moduleLogger = new Logger('MaintenanceService');

/** Clé du verrou consultatif (valeur arbitraire, propre à cette tâche). */
const ADVISORY_LOCK_KEY = 7_315_020_001;

export const OTP_RETENTION_HOURS = 24;
export const SESSION_RETENTION_DAYS = 90;
export const ANONYMIZATION_RETENTION_YEARS = 5;

export interface MaintenanceResult {
  /** `false` si une autre instance détenait déjà le verrou. */
  ran: boolean;
  otpsDeleted: number;
  sessionsDeleted: number;
  relationshipsEnded: number;
  clientsAnonymized: number;
}

/** Entretien sur UNE base (mono-IMF historique, ou une IMF précise). */
export async function runMaintenance(targetPool: Pool = defaultPool): Promise<MaintenanceResult> {
  const conn = await targetPool.connect();
  try {
    const lock = await conn.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_lock($1) AS locked`,
      [ADVISORY_LOCK_KEY]
    );
    if (!lock.rows[0].locked) {
      return {
        ran: false,
        otpsDeleted: 0,
        sessionsDeleted: 0,
        relationshipsEnded: 0,
        clientsAnonymized: 0,
      };
    }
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
      // Fin de relation (RGPD/LCB-FT) : client sans aucun produit/demande actif.
      const relationshipsEnded = await conn.query(
        `UPDATE clients c SET relationship_end = CURRENT_DATE
          WHERE c.status = 'client'
            AND c.relationship_end IS NULL
            AND NOT EXISTS (SELECT 1 FROM savings_accounts sa WHERE sa.client_id = c.id AND sa.status = 'actif')
            AND NOT EXISTS (SELECT 1 FROM contracts ct WHERE ct.client_id = c.id AND ct.status IN ('actif', 'impaye', 'contentieux'))
            AND NOT EXISTS (SELECT 1 FROM tontine_members tm WHERE tm.client_id = c.id AND tm.status = 'actif')
            AND NOT EXISTS (
              SELECT 1 FROM loan_applications la
              WHERE la.client_id = c.id
                AND la.status IN ('brouillon', 'soumise', 'en_evaluation', 'en_comite', 'approuvee')
            )`
      );
      // Anonymisation à l'échéance des 5 ans — jamais pour un client sous gel.
      const anonymized = await conn.query(
        `UPDATE clients SET
            first_name = 'Anonymise', last_name = 'RGPD', legal_name = NULL,
            phone = NULL, email = NULL, anonymized_at = now()
          WHERE anonymized_at IS NULL
            AND aml_status <> 'gel'
            AND relationship_end IS NOT NULL
            AND relationship_end < CURRENT_DATE - make_interval(years => $1)`,
        [ANONYMIZATION_RETENTION_YEARS]
      );
      return {
        ran: true,
        otpsDeleted: otps.rowCount ?? 0,
        sessionsDeleted: sessions.rowCount ?? 0,
        relationshipsEnded: relationshipsEnded.rowCount ?? 0,
        clientsAnonymized: anonymized.rowCount ?? 0,
      };
    } finally {
      await conn.query(`SELECT pg_advisory_unlock($1)`, [ADVISORY_LOCK_KEY]);
    }
  } finally {
    conn.release();
  }
}

/** Entretien sur chaque IMF active (multi-IMF), ou sur le pool par défaut
 *  (mono-IMF — comportement historique inchangé). Une IMF en échec n'empêche
 *  pas les autres. */
export async function runMaintenanceEverywhere(): Promise<Record<string, MaintenanceResult>> {
  if (!isMultiImf()) {
    return { default: await runMaintenance() };
  }
  const results: Record<string, MaintenanceResult> = {};
  for (const est of await listActiveEstablishments()) {
    try {
      results[est.slug] = await runMaintenance(await getPool(est.slug));
    } catch (err) {
      results[est.slug] = {
        ran: false,
        otpsDeleted: 0,
        sessionsDeleted: 0,
        relationshipsEnded: 0,
        clientsAnonymized: 0,
      };
      moduleLogger.error(
        `Entretien en échec pour ${est.slug} : ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  return results;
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
      runMaintenanceEverywhere()
        .then(results => {
          for (const [slug, r] of Object.entries(results)) {
            if (
              r.ran &&
              (r.otpsDeleted > 0 ||
                r.sessionsDeleted > 0 ||
                r.relationshipsEnded > 0 ||
                r.clientsAnonymized > 0)
            ) {
              this.logger.log(
                `Entretien${slug === 'default' ? '' : ` (${slug})`} : ${r.otpsDeleted} code(s) OTP, ${r.sessionsDeleted} session(s) clientes purgés, ${r.relationshipsEnded} relation(s) client terminée(s), ${r.clientsAnonymized} client(s) anonymisé(s).`
              );
            }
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
