// Client supervision des sauvegardes / DRP (D10c) — /api/v1/backups/* (lecture
// seule, parametrage.lire).
import { apiFetch } from './api';

export interface ApiBackupEntry {
  name: string;
  at: string;
  monthly: boolean;
  sizeBytes: number;
}

export interface ApiRestoreExercise {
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

export interface ApiBackupStatus {
  configured: boolean;
  asOf: string;
  lastBackup: ApiBackupEntry | null;
  backups: ApiBackupEntry[];
  wal: { count: number; lastAt: string | null } | null;
  rpo: { targetMinutes: number; observedMinutes: number | null; ok: boolean | null };
  rto: {
    targetMinutes: number;
    lastObservedMinutes: number | null;
    maxObservedMinutes: number | null;
    ok: boolean | null;
  };
  lastRestore: ApiRestoreExercise | null;
  alerts: string[];
}

export async function fetchBackupStatus(): Promise<ApiBackupStatus> {
  const res = await apiFetch<{ status: ApiBackupStatus }>('/api/v1/backups/status');
  return res.status;
}

export async function fetchRestoreExercises(): Promise<ApiRestoreExercise[]> {
  const res = await apiFetch<{ restores: ApiRestoreExercise[] }>('/api/v1/backups/restores');
  return res.restores;
}
