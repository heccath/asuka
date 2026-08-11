#!/usr/bin/env node
// Mock serveur du protocole de synchronisation (ADR-002 / spec sync.yaml).
// Sans dépendances (node:http) — utilisé par le spike Flutter (SP0-T8) et les
// tests de la Phase 4.
//
// Configuration (env) :
//   PORT            port d'écoute (défaut 4100)
//   MOCK_DROP_RATE  probabilité 0..1 de « couper » la connexion (défaut 0)
//   MOCK_TIMEOUT_MS délai avant abandon (timeout simulé, défaut 0 = réponse immédiate)
//   MOCK_LATENCY_MS latence ajoutée (défaut 0)
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT) || 4100;
const DROP_RATE = Number(process.env.MOCK_DROP_RATE) || 0;
const TIMEOUT_MS = Number(process.env.MOCK_TIMEOUT_MS) || 0;
const LATENCY_MS = Number(process.env.MOCK_LATENCY_MS) || 0;

// --- État en mémoire (mock) ----------------------------------------------
const state = {
  // client_uuid → résultat (réponse réentrante)
  results: new Map(),
  // compteur de reçus par « caisse/jour » (simplifié : clé device+date)
  receiptSeq: new Map(),
  // référentiels versionnés
  catalogs: new Map(),
  sinceCounter: 0,
};

function nextReceipt(deviceId) {
  const key = `${deviceId}:${new Date().toISOString().slice(0, 10)}`;
  const seq = (state.receiptSeq.get(key) ?? 0) + 1;
  state.receiptSeq.set(key, seq);
  return `R-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${String(seq).padStart(4, '0')}`;
}

function sinceToken() {
  state.sinceCounter += 1;
  return `tok-${state.sinceCounter}`;
}

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'X-Request-Id': `req-${Date.now()}` });
  res.end(JSON.stringify(body));
}

function error(res, code, message, extra = {}) {
  json(res, code, { code: 'SYNC_MOCK_ERROR', message, request_id: `req-${Date.now()}`, ...extra });
}

// --- Handlers -------------------------------------------------------------
function handlePush(body) {
  const { device_id: deviceId, operations = [] } = body;
  const accepted = [];
  const conflicts = [];
  const rejected = [];

  for (const op of operations) {
    const { client_uuid: clientUuid, entity_type: entityType, payload } = op;
    if (!clientUuid || !entityType || !payload) {
      rejected.push({ client_uuid: clientUuid, status: 'rejetee', error: { code: 'VALIDATION', message: 'champ manquant' } });
      continue;
    }
    // Idempotence : résultat déjà produit → réponse réentrante
    if (state.results.has(clientUuid)) {
      accepted.push(state.results.get(clientUuid));
      continue;
    }
    // Règle de conflit simulée : client avec coordonnées modifiées deux fois
    if (entityType === 'prospect' && payload.duplicate === true) {
      const result = { client_uuid: clientUuid, status: 'en_conflit', conflict: { type: 'prospect', reason: 'coordonnées modifiées simultanément' } };
      state.results.set(clientUuid, result);
      conflicts.push(result);
      continue;
    }
    const result = {
      client_uuid: clientUuid,
      status: 'traitee',
      receipt_no: nextReceipt(deviceId ?? 'device'),
      processed_at: new Date().toISOString(),
    };
    state.results.set(clientUuid, result);
    accepted.push(result);
  }

  return {
    accepted,
    conflicts,
    rejected,
    next_token: sinceToken(),
  };
}

function handlePull(since) {
  const entities = [];
  const version = since ? sinceVersion(since) : -1; // sans since : pull complet
  for (const [type, items] of state.catalogs) {
    for (const item of items) {
      if (item.version > version) {
        entities.push({ type, id: item.id, version: item.version, data: item.data });
      }
    }
  }
  return {
    since_token: sinceToken(),
    entities,
    receipts: [...state.results.values()].filter((r) => r.receipt_no),
    resolved_conflicts: [],
  };
}

function sinceVersion(since) {
  const m = /^tok-(\d+)$/.exec(since ?? '');
  return m ? Number(m[1]) : 0;
}

// --- Serveur --------------------------------------------------------------
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const path = url.pathname;

  // Simulateur de coupure réseau
  if (Math.random() < DROP_RATE) {
    req.destroy(); // connexion « coupée »
    return;
  }

  const respond = (fn) => {
    if (TIMEOUT_MS > 0) {
      // Timeout simulé : le serveur « ne répond jamais » (la connexion est coupée)
      setTimeout(() => req.destroy(), TIMEOUT_MS);
      return;
    }
    const apply = () => {
      const body = fn();
      json(res, 200, body);
    };
    if (LATENCY_MS > 0) setTimeout(apply, LATENCY_MS);
    else apply();
  };

  const readBody = (cb) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      try {
        cb(JSON.parse(raw || '{}'));
      } catch {
        error(res, 422, 'Corps JSON invalide');
      }
    });
  };

  if (req.method === 'POST' && path === '/api/v1/sync/push') {
    return readBody((body) => respond(() => handlePush(body)));
  }
  if (req.method === 'POST' && path === '/api/v1/sync/ack') {
    return readBody(() => {
      res.writeHead(204);
      res.end();
    });
  }
  if (req.method === 'GET' && path === '/api/v1/sync/pull') {
    return respond(() => handlePull(url.searchParams.get('since') ?? ''));
  }
  if (req.method === 'GET' && path.startsWith('/api/v1/sync/catalog/')) {
    const type = path.split('/').pop();
    const items = state.catalogs.get(type) ?? [];
    return respond(() => ({ type, since: sinceToken(), items }));
  }
  if (req.method === 'GET' && path === '/health') {
    return json(res, 200, { status: 'ok', mock: true });
  }
  error(res, 404, `Inconnu : ${req.method} ${path}`);
});

server.listen(PORT, () => {
  console.log(`🧪 Mock sync sur http://localhost:${PORT}/api/v1/sync`);
  console.log(`   drop=${DROP_RATE} timeout=${TIMEOUT_MS}ms latency=${LATENCY_MS}ms`);
});
