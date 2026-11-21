// Supervision des sauvegardes et de la reprise après sinistre (D10c) — LECTURE
// SEULE. Source : le volume de sauvegarde (`BACKUP_DIR`, voir scripts/backup et
// docs/backup-disaster-recovery.md) :
//   base/<AAAAMMJJ_HHMMSS>[_monthly]/   une sauvegarde de base (pg_basebackup)
//   wal/<segment>                       archivage WAL continu (PITR)
//   restore-reports/*.json              un rapport par exercice de restauration
//                                       (écrit par scripts/backup/pg-restore-report.sh)
// Aucune écriture, aucun accès à la base : l'état est celui des fichiers.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

/** Cibles du plan de reprise (backup-disaster-recovery.md §2). */
export const RPO_TARGET_MINUTES = 15;
export const RTO_TARGET_MINUTES = 240;
/** Un exercice de restauration est attendu au moins une fois par mois. */
export const RESTORE_EXERCISE_MAX_AGE_DAYS = 35;
/** Sauvegarde de base quotidienne : au-delà de 36 h, on alerte. */
export const BACKUP_MAX_AGE_HOURS = 36;

export interface BackupEntry {
  name: string;
  at: string;
  monthly: boolean;
  sizeBytes: number;
}

export interface RestoreExercise {
  id: string;
  kind: string;
  startedAt: string;
  finishedAt: string | null;
  durationMinutes: number | null;
  status: 'reussi' | 'echec' | 'partiel';
  backupName: string | null;
  targetTime: string | null;
  checksPassed: number | null;
  checksTotal: number | null;
  notes: string | null;
}

export interface BackupStatus {
  configured: boolean;
  asOf: string;
  lastBackup: BackupEntry | null;
  backups: BackupEntry[];
  wal: { count: number; lastAt: string | null } | null;
  rpo: { targetMinutes: number; observedMinutes: number | null; ok: boolean | null };
  rto: {
    targetMinutes: number;
    lastObservedMinutes: number | null;
    maxObservedMinutes: number | null;
    ok: boolean | null;
  };
  lastRestore: RestoreExercise | null;
  alerts: string[];
}

export function backupDirFromEnv(): string | null {
  const dir = process.env.BACKUP_DIR?.trim();
  return dir ? dir : null;
}

async function safeReaddir(dir: string): Promise<string[] | null> {
  try {
    return await readdir(dir);
  } catch {
    return null;
  }
}

async function dirSize(dir: string, depth = 0): Promise<number> {
  const names = (await safeReaddir(dir)) ?? [];
  let total = 0;
  for (const n of names) {
    try {
      const st = await stat(join(dir, n));
      if (st.isDirectory()) total += depth < 3 ? await dirSize(join(dir, n), depth + 1) : 0;
      else total += st.size;
    } catch {
      // fichier disparu pendant la lecture : ignoré
    }
  }
  return total;
}

const BASE_NAME_RE = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})(_monthly)?$/;

/** Date d'une sauvegarde d'après son nom (AAAAMMJJ_HHMMSS, heure du serveur lue en UTC). */
export function parseBackupName(name: string): { at: Date; monthly: boolean } | null {
  const m = BASE_NAME_RE.exec(name);
  if (!m) return null;
  const at = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  return Number.isNaN(at.getTime()) ? null : { at, monthly: Boolean(m[7]) };
}

async function readBackups(dir: string): Promise<BackupEntry[] | null> {
  const names = await safeReaddir(join(dir, 'base'));
  if (names === null) return null;
  const entries: BackupEntry[] = [];
  for (const name of names) {
    const parsed = parseBackupName(name);
    if (!parsed) continue;
    entries.push({
      name,
      at: parsed.at.toISOString(),
      monthly: parsed.monthly,
      sizeBytes: await dirSize(join(dir, 'base', name)),
    });
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

async function readWal(dir: string): Promise<{ count: number; lastAt: string | null } | null> {
  const names = await safeReaddir(join(dir, 'wal'));
  if (names === null) return null;
  let last = 0;
  for (const n of names) {
    try {
      last = Math.max(last, (await stat(join(dir, 'wal', n))).mtimeMs);
    } catch {
      // ignoré
    }
  }
  return { count: names.length, lastAt: last > 0 ? new Date(last).toISOString() : null };
}

function asDate(v: unknown): Date | null {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Lit les rapports d'exercice ; un fichier illisible ou mal formé est ignoré. */
export async function readRestoreExercises(dir: string): Promise<RestoreExercise[]> {
  const names = (await safeReaddir(join(dir, 'restore-reports'))) ?? [];
  const out: RestoreExercise[] = [];
  for (const file of names.filter(n => n.endsWith('.json'))) {
    try {
      const raw = JSON.parse(await readFile(join(dir, 'restore-reports', file), 'utf8')) as Record<
        string,
        unknown
      >;
      const started = asDate(raw.startedAt);
      if (!started) continue;
      const finished = asDate(raw.finishedAt);
      const status =
        raw.status === 'reussi' || raw.status === 'partiel' ? raw.status : ('echec' as const);
      const checks = (raw.checks ?? {}) as { passed?: unknown; total?: unknown };
      out.push({
        id: file.replace(/\.json$/, ''),
        kind: typeof raw.kind === 'string' ? raw.kind : 'ponctuel',
        startedAt: started.toISOString(),
        finishedAt: finished ? finished.toISOString() : null,
        durationMinutes: finished
          ? Math.max(0, Math.round(((finished.getTime() - started.getTime()) / 60000) * 10) / 10)
          : null,
        status,
        backupName: typeof raw.backupName === 'string' && raw.backupName ? raw.backupName : null,
        targetTime: asDate(raw.targetTime)?.toISOString() ?? null,
        checksPassed: typeof checks.passed === 'number' ? checks.passed : null,
        checksTotal: typeof checks.total === 'number' ? checks.total : null,
        notes: typeof raw.notes === 'string' && raw.notes ? raw.notes : null,
      });
    } catch {
      // rapport illisible : ignoré, ne doit pas masquer les autres
    }
  }
  return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** État des sauvegardes + RPO/RTO observés + alertes. `dir` null → non configuré. */
export async function getBackupStatus(
  dir: string | null = backupDirFromEnv(),
  now: Date = new Date()
): Promise<BackupStatus> {
  const status: BackupStatus = {
    configured: false,
    asOf: now.toISOString(),
    lastBackup: null,
    backups: [],
    wal: null,
    rpo: { targetMinutes: RPO_TARGET_MINUTES, observedMinutes: null, ok: null },
    rto: {
      targetMinutes: RTO_TARGET_MINUTES,
      lastObservedMinutes: null,
      maxObservedMinutes: null,
      ok: null,
    },
    lastRestore: null,
    alerts: [],
  };
  if (!dir) {
    status.alerts.push('Aucun répertoire de sauvegarde configuré (variable BACKUP_DIR).');
    return status;
  }
  const backups = await readBackups(dir);
  if (backups === null) {
    status.alerts.push(`Répertoire de sauvegarde illisible ou sans dossier « base » : ${dir}.`);
    return status;
  }
  status.configured = true;
  status.backups = backups.slice(0, 30);
  status.lastBackup = backups[0] ?? null;
  status.wal = await readWal(dir);

  const exercises = await readRestoreExercises(dir);
  status.lastRestore = exercises[0] ?? null;

  // RPO observé : ancienneté du dernier point récupérable (WAL ou base).
  const lastPoints = [status.lastBackup?.at, status.wal?.lastAt]
    .filter((v): v is string => Boolean(v))
    .map(v => new Date(v).getTime());
  if (lastPoints.length > 0) {
    const minutes = Math.max(0, Math.round((now.getTime() - Math.max(...lastPoints)) / 60000));
    status.rpo.observedMinutes = minutes;
    status.rpo.ok = minutes <= RPO_TARGET_MINUTES;
  }

  // RTO observé : durée des restaurations réussies (ou partielles) chronométrées.
  const durations = exercises
    .filter(e => e.status !== 'echec' && e.durationMinutes !== null)
    .map(e => e.durationMinutes as number);
  if (durations.length > 0) {
    status.rto.lastObservedMinutes = durations[0];
    status.rto.maxObservedMinutes = Math.max(...durations);
    status.rto.ok = status.rto.maxObservedMinutes <= RTO_TARGET_MINUTES;
  }

  if (!status.lastBackup) {
    status.alerts.push('Aucune sauvegarde de base trouvée.');
  } else if (
    now.getTime() - new Date(status.lastBackup.at).getTime() >
    BACKUP_MAX_AGE_HOURS * 3600e3
  ) {
    status.alerts.push(
      `Dernière sauvegarde de base trop ancienne (plus de ${BACKUP_MAX_AGE_HOURS} h).`
    );
  }
  if (status.wal === null) {
    status.alerts.push('Archivage WAL absent : pas de restauration à un instant précis (PITR).');
  }
  if (status.rpo.ok === false) {
    status.alerts.push(
      `RPO observé (${status.rpo.observedMinutes} min) au-delà de la cible (${RPO_TARGET_MINUTES} min).`
    );
  }
  if (status.rto.ok === false) {
    status.alerts.push(
      `RTO observé (${status.rto.maxObservedMinutes} min) au-delà de la cible (${RTO_TARGET_MINUTES} min).`
    );
  }
  if (!status.lastRestore) {
    status.alerts.push('Aucun exercice de restauration enregistré.');
  } else {
    if (status.lastRestore.status === 'echec') {
      status.alerts.push('Le dernier exercice de restauration a échoué.');
    }
    const ageDays = (now.getTime() - new Date(status.lastRestore.startedAt).getTime()) / 86400e3;
    if (ageDays > RESTORE_EXERCISE_MAX_AGE_DAYS) {
      status.alerts.push(
        `Dernier exercice de restauration il y a plus de ${RESTORE_EXERCISE_MAX_AGE_DAYS} jours.`
      );
    }
  }
  return status;
}

export async function listRestoreExercises(
  dir: string | null = backupDirFromEnv()
): Promise<RestoreExercise[]> {
  return dir ? readRestoreExercises(dir) : [];
}
