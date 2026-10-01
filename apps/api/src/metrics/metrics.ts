// =============================================================================
// Métriques Prometheus (SP9-T3 — monitoring-sla.md §3, prometheus.yml job « api »)
//
// Registre minimal SANS dépendance externe (le socle du sprint 0 ne veut pas
// d'agent d'exportation pour le MVP) :
//   - http_requests_total{method,route,status}      compteur de requêtes
//   - http_request_duration_seconds{method,route}    histogramme de latence
//   - http_requests_inflight{method}                 requêtes en cours
//   - process_*                                      CPU, mémoire, uptime, node
//   - db_pool_total / _idle / _waiting               pool PostgreSQL
//   - event_loop_lag_seconds                         blocage de la boucle
//
// Exposé sur GET /metrics (protégé par METRICS_TOKEN si défini).
// =============================================================================
import type { NextFunction, Request, Response } from 'express';

import { pool } from '../db/client.js';

// ---------------------------------------------------------------------------
// Registre générique (format texte Prometheus 0.0.4)
// ---------------------------------------------------------------------------
type Labels = Record<string, string | number>;

function labelString(labels: Labels): string {
  const parts = Object.entries(labels).map(
    ([k, v]) => `${k}="${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  );
  return parts.length > 0 ? `{${parts.join(',')}}` : '';
}

class Counter {
  private values = new Map<string, number>();

  inc(labels: Labels, by = 1): void {
    const key = JSON.stringify(labels);
    this.values.set(key, (this.values.get(key) ?? 0) + by);
  }

  get(labels: Labels): number {
    return this.values.get(JSON.stringify(labels)) ?? 0;
  }

  reset(): void {
    this.values.clear();
  }

  collect(name: string, help: string): string[] {
    const out = [`# HELP ${name} ${help}`, `# TYPE ${name} counter`];
    for (const [key, value] of this.values) {
      out.push(`${name}${labelString(JSON.parse(key) as Labels)} ${value}`);
    }
    return out;
  }
}

class Gauge {
  private values = new Map<string, number>();

  set(labels: Labels, value: number): void {
    this.values.set(JSON.stringify(labels), value);
  }

  inc(labels: Labels, by = 1): void {
    const key = JSON.stringify(labels);
    this.values.set(key, (this.values.get(key) ?? 0) + by);
  }

  dec(labels: Labels, by = 1): void {
    const key = JSON.stringify(labels);
    this.values.set(key, Math.max(0, (this.values.get(key) ?? 0) - by));
  }

  reset(): void {
    this.values.clear();
  }

  collect(name: string, help: string): string[] {
    const out = [`# HELP ${name} ${help}`, `# TYPE ${name} gauge`];
    for (const [key, value] of this.values) {
      out.push(`${name}${labelString(JSON.parse(key) as Labels)} ${value}`);
    }
    return out;
  }
}

class Histogram {
  private buckets: number[];
  private sums = new Map<string, number>();
  private counts = new Map<string, number>();
  private bucketCounts = new Map<string, Map<number, number>>();

  constructor(buckets: number[]) {
    this.buckets = [...buckets].sort((a, b) => a - b);
  }

  observe(labels: Labels, value: number): void {
    const key = JSON.stringify(labels);
    this.sums.set(key, (this.sums.get(key) ?? 0) + value);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    let perBucket = this.bucketCounts.get(key);
    if (!perBucket) {
      perBucket = new Map(this.buckets.map(b => [b, 0]));
      this.bucketCounts.set(key, perBucket);
    }
    for (const b of this.buckets) {
      if (value <= b) perBucket.set(b, (perBucket.get(b) ?? 0) + 1);
    }
  }

  reset(): void {
    this.sums.clear();
    this.counts.clear();
    this.bucketCounts.clear();
  }

  collect(name: string, help: string): string[] {
    const out = [`# HELP ${name} ${help}`, `# TYPE ${name} histogram`];
    for (const [key, perBucket] of this.bucketCounts) {
      const suffix = labelString(JSON.parse(key) as Labels);
      const base =
        suffix.length > 0 ? `${name}_bucket${suffix.slice(0, -1)},le=` : `${name}_bucket{le=`;
      for (const b of this.buckets) {
        out.push(`${base}"${b}"} ${perBucket.get(b) ?? 0}`);
      }
      out.push(`${base}"+Inf"} ${this.counts.get(key) ?? 0}`);
      out.push(`${name}_sum${suffix} ${this.sums.get(key) ?? 0}`);
      out.push(`${name}_count${suffix} ${this.counts.get(key) ?? 0}`);
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Métriques HTTP
// ---------------------------------------------------------------------------
const httpRequests = new Counter();
const httpDuration = new Histogram([0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]);
const httpInflight = new Gauge();

/** Route « stable » pour les labels : pattern Express si disponible, sinon chemin brut. */
function routeLabel(req: Request): string {
  const route = req.route as { path?: unknown } | undefined;
  const path = route?.path;
  if (typeof path === 'string') return `${req.baseUrl ?? ''}${path}`;
  return req.path ?? '/';
}

/** Enregistre une requête (utilisé par le middleware ET par les tests). */
export function recordRequest(
  method: string,
  route: string,
  status: number,
  durationMs: number
): void {
  const labels = { method, route, status };
  httpRequests.inc(labels, 1);
  httpDuration.observe({ method, route }, durationMs / 1000);
}

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  const method = req.method;
  httpInflight.inc({ method }, 1);
  res.once('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    httpInflight.dec({ method }, 1);
    recordRequest(method, routeLabel(req), res.statusCode, durationMs);
  });
  next();
}

// ---------------------------------------------------------------------------
// Métriques process / pool / event loop
// ---------------------------------------------------------------------------
const cpuStart = process.cpuUsage();

let lagProbe: NodeJS.Timeout | null = null;
let eventLoopLagSeconds = 0;

/** Sonde de blocage de la boucle (démarrée paresseusement au 1er scrape). */
function ensureLagProbe(): void {
  if (lagProbe) return;
  let last = process.hrtime.bigint();
  lagProbe = setInterval(() => {
    const now = process.hrtime.bigint();
    // L'intervalle est de 1 s : un retard > 1 s trahit une boucle bloquée.
    eventLoopLagSeconds = Math.max(0, Number(now - last) / 1e9 - 1);
    last = now;
  }, 1000);
  lagProbe.unref();
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------
function poolStats(): { total: number; idle: number; waiting: number } {
  return {
    total: pool.totalCount ?? 0,
    idle: pool.idleCount ?? 0,
    waiting: pool.waitingCount ?? 0,
  };
}

/** Rendu complet au format texte Prometheus. */
export function renderMetrics(): string {
  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();
  const cpuSeconds = (cpu.user - cpuStart.user + (cpu.system - cpuStart.system)) / 1e6;
  const p = poolStats();

  const lines: string[] = [
    '# HELP asuka_build_info Informations de version du service',
    '# TYPE asuka_build_info gauge',
    `asuka_build_info{version="${String(process.env.NPM_PACKAGE_VERSION ?? 'v1-pilote')}"} 1`,
    "# HELP process_uptime_seconds Durée d'exécution du processus",
    '# TYPE process_uptime_seconds gauge',
    `process_uptime_seconds ${process.uptime()}`,
    '# HELP process_cpu_seconds_total Secondes CPU consommées (user+system)',
    '# TYPE process_cpu_seconds_total counter',
    `process_cpu_seconds_total ${cpuSeconds}`,
    '# HELP process_resident_memory_bytes RSS du processus',
    '# TYPE process_resident_memory_bytes gauge',
    `process_resident_memory_bytes ${mem.rss}`,
    '# HELP process_heap_bytes Taille du tas Node.js',
    '# TYPE process_heap_bytes gauge',
    `process_heap_bytes ${mem.heapUsed}`,
    '# HELP process_node_info Version de Node.js',
    '# TYPE process_node_info gauge',
    `process_node_info{version="${String(process.version).replace(/"/g, '')}"} 1`,
    "# HELP event_loop_lag_seconds Retard de la boucle d'événements (s)",
    '# TYPE event_loop_lag_seconds gauge',
    `event_loop_lag_seconds ${eventLoopLagSeconds}`,
    '# HELP db_pool_total Connexions PostgreSQL totales',
    '# TYPE db_pool_total gauge',
    `db_pool_total ${p.total}`,
    '# HELP db_pool_idle Connexions PostgreSQL inactives',
    '# TYPE db_pool_idle gauge',
    `db_pool_idle ${p.idle}`,
    "# HELP db_pool_waiting Requêtes en attente d'une connexion",
    '# TYPE db_pool_waiting gauge',
    `db_pool_waiting ${p.waiting}`,
  ];
  lines.push(...httpInflight.collect('http_requests_inflight', 'Requêtes HTTP en cours'));
  lines.push(
    ...httpRequests.collect('http_requests_total', 'Requêtes HTTP par méthode, route et statut')
  );
  lines.push(...httpDuration.collect('http_request_duration_seconds', 'Latence HTTP (secondes)'));
  return `${lines.join('\n')}\n`;
}

/** Réinitialise les métriques HTTP (tests uniquement). */
export function resetMetrics(): void {
  httpRequests.reset();
  httpDuration.reset();
  httpInflight.reset();
}

// ---------------------------------------------------------------------------
// Handler Express
// ---------------------------------------------------------------------------
/** Auth optionnelle par jeton : si METRICS_TOKEN est défini, le scrape doit le présenter. */
export function metricsAuth(req: Request, res: Response, next: NextFunction): void {
  const token = process.env.METRICS_TOKEN;
  if (!token) {
    next();
    return;
  }
  if (req.header('authorization') === `Bearer ${token}`) {
    next();
    return;
  }
  res.status(401).json({ error: 'unauthorized', message: 'Jeton métriques requis.' });
}

export function metricsHandler(_req: Request, res: Response): void {
  ensureLagProbe();
  res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
  res.send(renderMetrics());
}
