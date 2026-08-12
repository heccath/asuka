// Tests unitaires du registre Prometheus (SP9-T3) — sans base de données.
// Le module importe le pool mais n'ouvre aucune connexion tant qu'on ne fait
// pas de requête : renderMetrics() lit les compteurs in-process.
import { describe, expect, it } from 'vitest';

import { recordRequest, renderMetrics, resetMetrics } from './metrics.js';

describe('Métriques Prometheus (SP9-T3)', () => {
  it('expose les métriques au format texte Prometheus (HELP + TYPE)', () => {
    resetMetrics();
    const out = renderMetrics();

    expect(out).toContain('# TYPE http_requests_total counter');
    expect(out).toContain('# TYPE http_request_duration_seconds histogram');
    expect(out).toContain('# TYPE http_requests_inflight gauge');
    expect(out).toContain('# TYPE process_resident_memory_bytes gauge');
    expect(out).toContain('# TYPE db_pool_total gauge');
    expect(out).toContain('# TYPE event_loop_lag_seconds gauge');
  });

  it('compte les requêtes par méthode, route et statut', () => {
    resetMetrics();
    recordRequest('GET', '/health', 200, 3.2);
    recordRequest('POST', '/api/v1/auth/login', 401, 41);
    recordRequest('GET', '/health', 200, 2.8);

    const out = renderMetrics();
    expect(out).toContain('http_requests_total{method="GET",route="/health",status="200"} 2');
    expect(out).toContain('http_requests_total{method="POST",route="/api/v1/auth/login",status="401"} 1');
  });

  it('remplit les buckets de l’histogramme de latence', () => {
    resetMetrics();
    recordRequest('GET', '/health', 200, 30); // 30 ms → bucket 0.05
    recordRequest('GET', '/health', 200, 1200); // 1,2 s → buckets 1 et 2,5

    const out = renderMetrics();
    expect(out).toContain('http_request_duration_seconds_bucket{method="GET",route="/health",le="0.05"} 1');
    expect(out).toContain('http_request_duration_seconds_bucket{method="GET",route="/health",le="1"} 1');
    expect(out).toContain('http_request_duration_seconds_bucket{method="GET",route="/health",le="2.5"} 2');
    expect(out).toContain('http_request_duration_seconds_bucket{method="GET",route="/health",le="+Inf"} 2');
    expect(out).toContain('http_request_duration_seconds_sum{method="GET",route="/health"} 1.23');
    expect(out).toContain('http_request_duration_seconds_count{method="GET",route="/health"} 2');
  });

  it('réinitialise les compteurs entre les tests', () => {
    resetMetrics();
    recordRequest('GET', '/health', 200, 5);
    resetMetrics();
    expect(renderMetrics()).not.toContain('http_requests_total{');
  });
});
