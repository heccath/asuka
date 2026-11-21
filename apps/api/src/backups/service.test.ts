// Tests de la supervision des sauvegardes (D10c) — lecture seule d'un volume de
// sauvegarde fictif (répertoire temporaire). Aucune base requise.
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getBackupStatus, listRestoreExercises, parseBackupName } from './service.js';

let dir: string;
const NOW = new Date('2026-11-21T12:00:00Z');

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'asuka-backups-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function addBackup(name: string, bytes = 1000): Promise<void> {
  await mkdir(join(dir, 'base', name), { recursive: true });
  await writeFile(join(dir, 'base', name, 'base.tar.gz'), Buffer.alloc(bytes));
}
async function addWal(name: string, at: Date): Promise<void> {
  await mkdir(join(dir, 'wal'), { recursive: true });
  const f = join(dir, 'wal', name);
  await writeFile(f, 'x');
  await utimes(f, at, at);
}
async function addReport(file: string, body: Record<string, unknown>): Promise<void> {
  await mkdir(join(dir, 'restore-reports'), { recursive: true });
  await writeFile(join(dir, 'restore-reports', file), JSON.stringify(body));
}

describe('supervision des sauvegardes (D10c)', () => {
  it('lit la date d’une sauvegarde d’après son nom', () => {
    expect(parseBackupName('20261120_023000')?.at.toISOString()).toBe('2026-11-20T02:30:00.000Z');
    expect(parseBackupName('20261101_023000_monthly')?.monthly).toBe(true);
    expect(parseBackupName('n_importe_quoi')).toBeNull();
  });

  it('signale l’absence de configuration', async () => {
    const s = await getBackupStatus(null, NOW);
    expect(s.configured).toBe(false);
    expect(s.alerts[0]).toMatch(/BACKUP_DIR/);
  });

  it('état sain : sauvegarde récente, WAL frais, exercice réussi', async () => {
    await addBackup('20261121_020000', 2048);
    await addBackup('20261120_020000');
    await addWal('0001', new Date('2026-11-21T11:55:00Z'));
    await addReport('a.json', {
      kind: 'mensuel',
      startedAt: '2026-11-15T02:00:00Z',
      finishedAt: '2026-11-15T02:42:00Z',
      status: 'reussi',
      checks: { passed: 16, total: 16 },
    });
    const s = await getBackupStatus(dir, NOW);
    expect(s.configured).toBe(true);
    expect(s.lastBackup?.name).toBe('20261121_020000');
    expect(s.lastBackup?.sizeBytes).toBe(2048);
    expect(s.backups).toHaveLength(2);
    expect(s.rpo).toMatchObject({ observedMinutes: 5, ok: true });
    expect(s.rto).toMatchObject({ lastObservedMinutes: 42, maxObservedMinutes: 42, ok: true });
    expect(s.lastRestore?.checksPassed).toBe(16);
    expect(s.alerts).toEqual([]);
  });

  it('alerte : sauvegarde ancienne, RPO dépassé, RTO dépassé, exercice échu', async () => {
    await addBackup('20261118_020000');
    await addWal('0001', new Date('2026-11-18T03:00:00Z'));
    await addReport('old.json', {
      startedAt: '2026-09-01T02:00:00Z',
      finishedAt: '2026-09-01T07:00:00Z',
      status: 'reussi',
    });
    const s = await getBackupStatus(dir, NOW);
    expect(s.rpo.ok).toBe(false);
    expect(s.rto).toMatchObject({ maxObservedMinutes: 300, ok: false });
    const text = s.alerts.join(' | ');
    expect(text).toMatch(/trop ancienne/);
    expect(text).toMatch(/RPO observé/);
    expect(text).toMatch(/RTO observé/);
    expect(text).toMatch(/plus de 35 jours/);
  });

  it('signale l’absence de WAL et d’exercice, ignore un rapport illisible', async () => {
    await addBackup('20261121_020000');
    await mkdir(join(dir, 'restore-reports'), { recursive: true });
    await writeFile(join(dir, 'restore-reports', 'casse.json'), '{pas du json');
    const s = await getBackupStatus(dir, NOW);
    expect(s.wal).toBeNull();
    expect(s.alerts.join(' | ')).toMatch(/WAL absent/);
    expect(s.alerts.join(' | ')).toMatch(/Aucun exercice/);
    expect(await listRestoreExercises(dir)).toEqual([]);
  });

  it('un exercice en échec est signalé et exclu du RTO observé', async () => {
    await addBackup('20261121_020000');
    await addWal('0001', new Date('2026-11-21T11:58:00Z'));
    await addReport('ko.json', {
      startedAt: '2026-11-20T02:00:00Z',
      finishedAt: '2026-11-20T09:00:00Z',
      status: 'echec',
    });
    const s = await getBackupStatus(dir, NOW);
    expect(s.rto.ok).toBeNull();
    expect(s.alerts.join(' | ')).toMatch(/dernier exercice de restauration a échoué/);
  });
});
