/* eslint-disable no-console */
// Mesure SLA (SP20-T3) — sondes de disponibilité et de latence de l'API.
//
// Usage (depuis apps/api) :
//   yarn sla:measure                       # 60 sondes / 2 s (≈ 2 min, par défaut)
//   yarn sla:measure --probes 300 --interval 1000 --base http://localhost:3004
//   yarn sla:measure --report docs/reports/sla-2026-08-12.md
//
// Calcule : disponibilité (cible ≥ 99,5 %), latence p95 (cible ≤ 1 s), p99,
// écart-type et erreurs rencontrées. Génère un rapport markdown prêt à archiver.
// Idéal pour mesurer le SLA du 1ᵉʳ mois d'exploitation (SP20-T3).

// Par défaut : l'API (port 4004, voir apps/api/src/main.ts). Ne pas pointer
// sur l'app web (port 3004) : elle répond 307 → les sondes suivraient la
// redirection et mesureraient un mauvais service.
const API_BASE = process.env.API_BASE ?? 'http://localhost:4004';

interface Probe {
  ok: boolean;
  status: number | null;
  durationMs: number;
  at: string;
  error?: string;
}

function parseArgs(args: string[]): { probes: number; intervalMs: number; report?: string } {
  let probes = 60;
  let intervalMs = 2000;
  let report: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--probes') probes = Number(args[++i] ?? 60);
    else if (args[i] === '--interval') intervalMs = Number(args[++i] ?? 2000);
    else if (args[i] === '--report') report = args[++i];
  }
  return { probes, intervalMs, report };
}

function pct(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

async function probe(attempt = 1): Promise<Probe> {
  const at = new Date().toISOString();
  const start = performance.now();
  try {
    const res = await fetch(`${API_BASE}/health`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    const durationMs = performance.now() - start;
    // Une redirection (3xx) est un échec : le service cible ne répond pas
    // directement — c'est un comportement anormal pour /health.
    return { ok: res.status >= 200 && res.status < 300, status: res.status, durationMs, at };
  } catch (err) {
    const durationMs = performance.now() - start;
    // Une sonde peut échouer sur timeout réseau : 1 tentative supplémentaire.
    if (attempt < 2) {
      await new Promise(r => setTimeout(r, 300));
      return probe(attempt + 1);
    }
    return { ok: false, status: null, durationMs, at, error: (err as Error).message };
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main(): Promise<void> {
  const { probes, intervalMs, report } = parseArgs(process.argv.slice(2));
  console.log(`→ Mesure SLA : ${probes} sondes / intervalle ${intervalMs} ms sur ${API_BASE}`);
  console.log(`  Cibles : disponibilité ≥ 99,5 % · latence p95 ≤ 1 s\n`);

  const results: Probe[] = [];
  let consecutiveFailures = 0;
  let maxConsecutiveFailures = 0;
  let outageStart: string | null = null;

  for (let i = 0; i < probes; i++) {
    const p = await probe();
    results.push(p);
    if (p.ok) {
      if (outageStart) {
        console.log(`  ${i + 1}/${probes} — reprise après panne (début ${outageStart})`);
        outageStart = null;
      }
      consecutiveFailures = 0;
    } else {
      consecutiveFailures++;
      maxConsecutiveFailures = Math.max(maxConsecutiveFailures, consecutiveFailures);
      outageStart ??= p.at;
      console.log(
        `  ${i + 1}/${probes} — ÉCHEC (${p.status ?? 'connexion'}${p.error ? ` : ${p.error}` : ''})`
      );
    }
    if (i < probes - 1) await sleep(intervalMs);
  }

  const okCount = results.filter(p => p.ok).length;
  const availability = (okCount / results.length) * 100;
  const durations = results
    .filter(p => p.ok)
    .map(p => p.durationMs)
    .sort((a, b) => a - b);
  const p50 = pct(durations, 0.5);
  const p95 = pct(durations, 0.95);
  const p99 = pct(durations, 0.99);
  const avg = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
  const variance =
    durations.length > 1 ? durations.reduce((a, b) => a + (b - avg) ** 2, 0) / durations.length : 0;
  const stddev = Math.sqrt(variance);

  const windowMinutes = ((probes * intervalMs) / 60000).toFixed(1);
  const lines = [
    '# Rapport de mesure SLA',
    '',
    `- **Date** : ${new Date().toISOString()}`,
    `- **Cible** : \`${API_BASE}\` (endpoint \`/health\`)`,
    `- **Fenêtre de mesure** : ${probes} sondes × ${intervalMs} ms ≈ ${windowMinutes} min`,
    '',
    '## Résultats',
    '',
    '| Indicateur | Valeur mesurée | Cible | Statut |',
    '| --- | --- | --- | --- |',
    `| **Disponibilité** | ${availability.toFixed(2)} % | ≥ 99,5 % | ${availability >= 99.5 ? '✅' : '❌'} |`,
    `| **Latence moyenne** | ${avg.toFixed(1)} ms | — | |`,
    `| **Latence p50** | ${p50.toFixed(1)} ms | — | |`,
    `| **Latence p95** | ${p95.toFixed(1)} ms | ≤ 1 000 ms | ${p95 <= 1000 ? '✅' : '❌'} |`,
    `| **Latence p99** | ${p99.toFixed(1)} ms | — | |`,
    `| **Écart-type** | ${stddev.toFixed(1)} ms | — | |`,
    `| **Échecs** | ${results.length - okCount} / ${results.length} | 0 | ${okCount === results.length ? '✅' : '❌'} |`,
    `| **Panne la plus longue** | ${maxConsecutiveFailures} sondes consécutives | — | |`,
    '',
    '## Conclusion',
    '',
    okCount === results.length && availability >= 99.5 && p95 <= 1000
      ? '**SLA respecté sur la fenêtre de mesure.** ✅'
      : '**Cible SLA non atteinte sur cette fenêtre — investiguer.** ⚠️',
    '',
  ];

  if (results.some(p => !p.ok)) {
    lines.push('## Détail des échecs', '');
    lines.push('| # | Heure | Statut | Erreur |', '| --- | --- | --- | --- |');
    results.forEach((p, i) => {
      if (!p.ok)
        lines.push(`| ${i + 1} | ${p.at} | ${p.status ?? 'connexion'} | ${p.error ?? ''} |`);
    });
    lines.push('');
  }

  const body = lines.join('\n');
  console.log('\n' + body);
  if (report) {
    const { mkdir, writeFile } = await import('node:fs/promises');
    await mkdir(report.split('/').slice(0, -1).join('/') || '.', { recursive: true });
    await writeFile(report, body, 'utf8');
    console.log(`\n→ Rapport archivé : ${report}`);
  }
  process.exit(okCount === results.length && availability >= 99.5 && p95 <= 1000 ? 0 : 1);
}

main().catch(err => {
  console.error('Erreur :', err);
  process.exit(2);
});
