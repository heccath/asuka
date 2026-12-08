// Service de synchronisation hors-ligne — Phase 8 (fin-E2, ADR-002,
// docs/offline-sync.md §9-10, packages/api-contracts/openapi/sync.yaml).
//
// Avant cette phase, le protocole était entièrement spécifié (OpenAPI,
// mock Node packages/api-contracts/mock/mock-sync.mjs, client Dart
// packages/offline_sync déjà écrit et testé CONTRE CE MOCK) mais
// AUCUN module NestJS ne l'implémentait — confirmé par recherche, aucun
// répertoire `sync` n'existait, `sync_queue` (migration 0001) n'était
// alimentée par aucun code.
//
// Idempotence : `sync_queue.entity_uuid` porte une contrainte UNIQUE depuis
// la migration 0001 — un même `client_uuid` repoussé deux fois (reprise
// réseau après coupure, cas nominal du protocole) ne retraite JAMAIS
// l'opération : le résultat déjà produit est renvoyé tel quel (réponse
// réentrante, comme le mock `handlePush`).
//
// Portée volontairement BORNÉE pour cette phase : seuls les
// (entity_type, payload) dont le mapping vers la logique métier existante
// est SANS AMBIGUÏTÉ sont réellement appliqués —
//   - 'prospect'           → registerProspect (kyc/service.ts)
//   - 'collection_action'  → executeCollectionAction (collections/service.ts),
//     rattachée au DERNIER impayé actif du client (le payload terrain ne
//     porte pas d'arrear_id — résolu par la date d'échéance la plus ancienne
//     parmi les impayés non régularisés)
//   - 'repayment' avec payload.type === 'echeance' et reference_contrat
//     renseignée → recordRepayment (repayments/service.ts), exactement le
//     scénario de l'encaissement terrain de l'échéance (critère de sortie
//     explicite de la phase)
// Tout le reste (repayment type épargne/tontine, savings_txn, cash_op) est
// repoussé en `rejetee` avec un message explicite — PAS silencieusement
// perdu, PAS deviné : ces entity_type portent des identités ambiguës dans
// leur payload actuel (pas de compte d'épargne identifié, pas de caisse
// identifiée) qui exigeraient une décision produit avant un mapping fiable
// (voir decisions-phase8.md).
import { eq, sql } from 'drizzle-orm';

import { executeCollectionAction } from '../collections/service.js';
import { gatePermission } from '../common/auth/permissions.js';
import { getDb } from '../db/context.js';
import { contracts } from '../db/schema.js';
import { HttpError } from '../http-errors.js';
import { registerProspect } from '../kyc/service.js';
import { recordRepayment } from '../repayments/service.js';

export interface SyncOperationInput {
  client_uuid: string;
  entity_type: string;
  payload: Record<string, unknown>;
  emitted_at?: string;
  parent_entity_uuid?: string;
}

export interface OperationResultWire {
  client_uuid: string;
  status: 'traitee' | 'en_conflit' | 'rejetee';
  receipt_no?: string;
  conflict?: Record<string, unknown>;
  error?: Record<string, unknown>;
  processed_at?: string;
}

export interface SyncPushResult {
  accepted: OperationResultWire[];
  conflicts: OperationResultWire[];
  rejected: OperationResultWire[];
  next_token: string;
}

function sinceToken(): string {
  return `tok-${Date.now()}`;
}

/** Reçu définitif `R-YYYYMMDD-NNNN`, séquence par appareil et par jour
 *  (même format que le mock, offline-sync.md §10). */
async function nextReceipt(deviceId: string): Promise<string> {
  const day = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const seq = await getDb().execute<{ n: number }>(sql`
    SELECT count(*)::int + 1 AS n FROM sync_queue
    WHERE device_id = ${deviceId} AND receipt_no LIKE ${'R-' + day + '-%'}
  `);
  return `R-${day}-${String(seq.rows[0].n).padStart(4, '0')}`;
}

/** Dernier impayé ACTIF (non régularisé) du client — le payload terrain ne
 *  porte pas d'identifiant d'impayé, seulement l'identité du client. */
async function latestActiveArrear(clientId: string): Promise<string | null> {
  const rows = await getDb().execute<{ id: string }>(sql`
    SELECT a.id FROM arrears a
    JOIN contracts c ON c.id = a.contract_id
    WHERE c.client_id = ${clientId}::uuid AND a.status <> 'regularise'
    ORDER BY a.days_overdue DESC, a.created_at DESC
    LIMIT 1
  `);
  return rows.rows[0]?.id ?? null;
}

/** Structure propre de l'acteur connecté — utilisée comme repli pour une
 *  création de prospect hors-ligne sans `zone` (BUG B28, campagne de
 *  recette) : `registerProspect` retombait sinon sur « la plus ancienne
 *  agence de l'IMF », une valeur sans rapport avec l'agence réelle de
 *  l'agent, rejetée par la RLS pour tout agent hors de cette agence. */
async function actorStructureId(actorUserId: string): Promise<string | null> {
  const rows = await getDb().execute<{ structure_id: string | null }>(sql`
    SELECT structure_id FROM users WHERE id = ${actorUserId}::uuid
  `);
  return rows.rows[0]?.structure_id ?? null;
}

async function resolveContractByNo(contractNo: string): Promise<{ id: string } | null> {
  const rows = await getDb()
    .select({ id: contracts.id })
    .from(contracts)
    .where(eq(contracts.contractNo, contractNo))
    .limit(1);
  return rows[0] ?? null;
}

/** Applique une opération pour la première fois (jamais rejouée depuis la
 *  file — l'appelant a déjà vérifié l'absence d'une ligne `sync_queue`
 *  existante pour ce `client_uuid`). Ne lève jamais : toute erreur devient
 *  un résultat `rejetee` explicite. */
/** BUG B30 (campagne de recette) : avant ce correctif, `applyOperation`
 *  appelait directement les fonctions métier (`registerProspect`,
 *  `executeCollectionAction`, `recordRepayment`) sans jamais vérifier les
 *  permissions RBAC que la route back-office équivalente exige — un
 *  compte interne authentifié mais sans le droit correspondant pouvait
 *  encaisser un remboursement, exécuter une relance ou créer un prospect
 *  via la synchronisation hors-ligne. Mêmes couples module/action que
 *  les contrôleurs respectifs (`kyc.controller.ts` → clients.creer,
 *  `collections.controller.ts` → recouvrement.executer,
 *  `repayments.controller.ts` → caisse.encaisser). */
async function assertSyncPermission(
  actorUserId: string,
  module: string,
  action: string
): Promise<string | null> {
  try {
    await gatePermission(actorUserId, module, action);
    return null;
  } catch (err) {
    if (err instanceof HttpError && err.status === 403) {
      return err.message;
    }
    throw err;
  }
}

async function applyOperation(
  actorUserId: string,
  deviceId: string,
  op: SyncOperationInput
): Promise<OperationResultWire> {
  try {
    if (op.entity_type === 'prospect') {
      const forbidden = await assertSyncPermission(actorUserId, 'clients', 'creer');
      if (forbidden) {
        return {
          client_uuid: op.client_uuid,
          status: 'rejetee',
          error: { code: 'FORBIDDEN', message: forbidden },
        };
      }
      const nom = String(op.payload.nom ?? '').trim();
      const telephone = String(op.payload.telephone ?? '').trim();
      if (!nom || !telephone) {
        return {
          client_uuid: op.client_uuid,
          status: 'rejetee',
          error: { code: 'VALIDATION', message: 'nom et telephone requis.' },
        };
      }
      // Le formulaire terrain ne saisit qu'un nom complet (pas de prénom
      // distinct) — tout porté sur lastName, firstName vide (limitation
      // documentée, voir decisions-phase8.md).
      const zone = typeof op.payload.zone === 'string' ? op.payload.zone : undefined;
      await registerProspect({
        firstName: '',
        lastName: nom,
        phone: telephone,
        zone,
        structureId: zone ? undefined : ((await actorStructureId(actorUserId)) ?? undefined),
        onboardingChannel: 'agent',
      });
      return {
        client_uuid: op.client_uuid,
        status: 'traitee',
        receipt_no: await nextReceipt(deviceId),
        processed_at: new Date().toISOString(),
      };
    }

    if (op.entity_type === 'collection_action') {
      const forbidden = await assertSyncPermission(actorUserId, 'recouvrement', 'executer');
      if (forbidden) {
        return {
          client_uuid: op.client_uuid,
          status: 'rejetee',
          error: { code: 'FORBIDDEN', message: forbidden },
        };
      }
      const clientId = String(op.payload.client_uuid ?? '').trim();
      const action = String(op.payload.action ?? '');
      if (!clientId || !action) {
        return {
          client_uuid: op.client_uuid,
          status: 'rejetee',
          error: { code: 'VALIDATION', message: 'client_uuid et action requis.' },
        };
      }
      const VALID_ACTIONS = [
        'sms',
        'appel',
        'lettre',
        'visite',
        'mobilisation_caution',
        'mise_en_demeure',
      ];
      if (!VALID_ACTIONS.includes(action)) {
        return {
          client_uuid: op.client_uuid,
          status: 'rejetee',
          error: { code: 'VALIDATION', message: `action invalide : ${action}` },
        };
      }
      const arrearId = await latestActiveArrear(clientId);
      if (!arrearId) {
        return {
          client_uuid: op.client_uuid,
          status: 'rejetee',
          error: {
            code: 'NO_ARREAR',
            message: 'Aucun impayé actif pour ce client — relance non rattachée.',
          },
        };
      }
      const resultat = String(op.payload.resultat ?? '');
      const commentaire = typeof op.payload.commentaire === 'string' ? op.payload.commentaire : '';
      await executeCollectionAction({
        arrearId,
        actionType: action as
          'sms' | 'appel' | 'lettre' | 'visite' | 'mobilisation_caution' | 'mise_en_demeure',
        executedBy: actorUserId,
        result: [resultat, commentaire].filter(Boolean).join(' — '),
      });
      return {
        client_uuid: op.client_uuid,
        status: 'traitee',
        receipt_no: await nextReceipt(deviceId),
        processed_at: new Date().toISOString(),
      };
    }

    if (op.entity_type === 'repayment' && op.payload.type === 'echeance') {
      const forbidden = await assertSyncPermission(actorUserId, 'caisse', 'encaisser');
      if (forbidden) {
        return {
          client_uuid: op.client_uuid,
          status: 'rejetee',
          error: { code: 'FORBIDDEN', message: forbidden },
        };
      }
      const contractNo = String(op.payload.reference_contrat ?? '').trim();
      const montant = Number(op.payload.montant);
      if (!contractNo || !Number.isFinite(montant) || montant <= 0) {
        return {
          client_uuid: op.client_uuid,
          status: 'rejetee',
          error: { code: 'VALIDATION', message: 'reference_contrat et montant requis.' },
        };
      }
      const contract = await resolveContractByNo(contractNo);
      if (!contract) {
        return {
          client_uuid: op.client_uuid,
          status: 'rejetee',
          error: { code: 'NOT_FOUND', message: `Contrat « ${contractNo} » inconnu.` },
        };
      }
      await recordRepayment({
        contractId: contract.id,
        amount: montant,
        channel: 'hors_ligne',
        clientUuid: op.client_uuid,
        requestedBy: actorUserId,
      });
      return {
        client_uuid: op.client_uuid,
        status: 'traitee',
        receipt_no: await nextReceipt(deviceId),
        processed_at: new Date().toISOString(),
      };
    }

    // Hors périmètre de cette phase — voir l'en-tête du fichier.
    return {
      client_uuid: op.client_uuid,
      status: 'rejetee',
      error: {
        code: 'NOT_IMPLEMENTED',
        message: `Type « ${op.entity_type} » non pris en charge par la synchronisation automatique — saisie au back-office requise.`,
      },
    };
  } catch (err) {
    return {
      client_uuid: op.client_uuid,
      status: 'rejetee',
      error: { code: 'ERROR', message: err instanceof Error ? err.message : String(err) },
    };
  }
}

export async function pushBatch(
  actorUserId: string,
  deviceId: string,
  operations: SyncOperationInput[]
): Promise<SyncPushResult> {
  const accepted: OperationResultWire[] = [];
  const conflicts: OperationResultWire[] = [];
  const rejected: OperationResultWire[] = [];

  for (const op of operations) {
    if (!op.client_uuid || !op.entity_type || !op.payload) {
      rejected.push({
        client_uuid: op.client_uuid,
        status: 'rejetee',
        error: { code: 'VALIDATION', message: 'client_uuid, entity_type et payload requis.' },
      });
      continue;
    }

    // Idempotence : contrainte UNIQUE(entity_uuid) — insertion atomique,
    // jamais une lecture préalable qui laisserait une fenêtre de course
    // entre deux envois concurrents du même appareil (reprise réseau).
    const db = getDb();
    const inserted = await db.execute<{ id: string }>(sql`
      INSERT INTO sync_queue (device_id, entity_type, entity_uuid, payload, status, created_by)
      VALUES (${deviceId}, ${op.entity_type}, ${op.client_uuid}::uuid, ${JSON.stringify(op.payload)}::jsonb, 'en_cours', ${actorUserId}::uuid)
      ON CONFLICT (entity_uuid) DO NOTHING
      RETURNING id
    `);

    if (inserted.rows.length === 0) {
      // Déjà vu — réponse réentrante : le résultat mis en cache, jamais retraité.
      const existing = await db.execute<{
        status: string;
        result: unknown;
        receipt_no: string | null;
      }>(sql`
        SELECT status::text AS status, result, receipt_no FROM sync_queue WHERE entity_uuid = ${op.client_uuid}::uuid
      `);
      const row = existing.rows[0];
      if (!row || row.status === 'en_attente' || row.status === 'en_cours') {
        // Traitement toujours en cours (concurrence) — rejouable plus tard,
        // jamais perdu : on le rapporte comme rejeté temporaire plutôt que
        // de deviner un résultat qui n'existe pas encore.
        rejected.push({
          client_uuid: op.client_uuid,
          status: 'rejetee',
          error: { code: 'PROCESSING', message: 'Traitement en cours — réessayez.' },
        });
        continue;
      }
      const cached = (row.result ?? {
        client_uuid: op.client_uuid,
        status: row.status,
      }) as OperationResultWire;
      (cached.status === 'traitee'
        ? accepted
        : cached.status === 'en_conflit'
          ? conflicts
          : rejected
      ).push(cached);
      continue;
    }

    const result = await applyOperation(actorUserId, deviceId, op);
    await db.execute(sql`
      UPDATE sync_queue
      SET status = ${result.status}::sync_queue_status, result = ${JSON.stringify(result)}::jsonb,
          receipt_no = ${result.receipt_no ?? null}, processed_at = now()
      WHERE entity_uuid = ${op.client_uuid}::uuid
    `);
    (result.status === 'traitee'
      ? accepted
      : result.status === 'en_conflit'
        ? conflicts
        : rejected
    ).push(result);
  }

  return { accepted, conflicts, rejected, next_token: sinceToken() };
}

export interface AckItemInput {
  client_uuid: string;
  receipt_no: string;
}

export async function acknowledge(deviceId: string, acks: AckItemInput[]): Promise<void> {
  const db = getDb();
  for (const ack of acks) {
    await db.execute(sql`
      UPDATE sync_queue SET acknowledged_at = now()
      WHERE device_id = ${deviceId} AND entity_uuid = ${ack.client_uuid}::uuid
    `);
  }
}

export interface PulledEntityWire {
  type: string;
  id: string;
  version: number;
  data: Record<string, unknown>;
}

export interface SyncPullResult {
  since_token: string;
  entities: PulledEntityWire[];
  receipts: { client_uuid: string; receipt_no: string; processed_at: string }[];
  resolved_conflicts: unknown[];
}

const CATALOG_TYPES = [
  'product',
  'exchange_rate',
  'chart_account',
  'notification_template',
] as const;
export type CatalogType = (typeof CATALOG_TYPES)[number];

export function isCatalogType(type: string): type is CatalogType {
  return (CATALOG_TYPES as readonly string[]).includes(type);
}

/** Delta d'un référentiel. `exchange_rate` : aucune table dédiée dans ce
 *  système mono-devise (XOF) — toujours vide, jamais 404 (le type reste
 *  valide au sens du contrat, juste sans données à servir). */
export async function catalogDelta(type: CatalogType, since?: string): Promise<PulledEntityWire[]> {
  const db = getDb();
  const sinceDate = since ? new Date(since) : null;
  const sinceValid = sinceDate && !Number.isNaN(sinceDate.getTime()) ? sinceDate : null;

  if (type === 'product') {
    const rows = await db.execute<{
      id: string;
      version: number;
      code: string;
      name: string;
      type: string;
      status: string;
      updated_at: Date;
    }>(sql`
      SELECT id, version, code, name, type, status, updated_at FROM products
      ${sinceValid ? sql`WHERE updated_at > ${sinceValid}` : sql``}
      ORDER BY updated_at
    `);
    return rows.rows.map(r => ({
      type: 'product',
      id: r.id,
      version: r.version,
      data: { code: r.code, name: r.name, type: r.type, status: r.status },
    }));
  }
  if (type === 'chart_account') {
    const rows = await db.execute<{
      id: string;
      code: string;
      label: string;
      created_at: Date;
    }>(sql`
      SELECT id, code, label, created_at FROM chart_accounts
      ${sinceValid ? sql`WHERE created_at > ${sinceValid}` : sql``}
      ORDER BY created_at
    `);
    return rows.rows.map(r => ({
      type: 'chart_account',
      id: r.id,
      version: 1,
      data: { code: r.code, label: r.label },
    }));
  }
  if (type === 'notification_template') {
    // Pas de colonne de date sur cette table (migration 0001) — delta
    // incrémental impossible, le pull renvoie toujours l'intégralité (petit
    // référentiel, sans conséquence pratique).
    const rows = await db.execute<{ id: string; code: string; channel: string; body: string }>(sql`
      SELECT id, code, channel, body FROM notification_templates
    `);
    return rows.rows.map(r => ({
      type: 'notification_template',
      id: r.id,
      version: 1,
      data: { code: r.code, channel: r.channel, body: r.body },
    }));
  }
  // exchange_rate : système mono-devise, aucune table — toujours vide.
  return [];
}

export async function pull(
  actorUserId: string,
  deviceId: string,
  since?: string
): Promise<SyncPullResult> {
  const entities: PulledEntityWire[] = [];
  for (const type of ['product', 'chart_account', 'notification_template'] as const) {
    entities.push(...(await catalogDelta(type, since)));
  }
  // BUG B29 (campagne de recette) : filtrer par le seul `device_id` (une
  // chaîne arbitraire fournie par le client, jamais vérifiée) permettait à
  // n'importe quel acteur authentifié de lire les reçus d'un AUTRE acteur
  // en connaissant/devinant son `device_id` — désormais filtré aussi par
  // l'auteur réel de l'opération (`created_by`, migration 0115).
  const receiptsRows = await getDb().execute<{
    entity_uuid: string;
    receipt_no: string;
    processed_at: Date;
  }>(sql`
    SELECT entity_uuid, receipt_no, processed_at FROM sync_queue
    WHERE device_id = ${deviceId} AND created_by = ${actorUserId}::uuid
      AND receipt_no IS NOT NULL AND acknowledged_at IS NULL
  `);
  return {
    since_token: sinceToken(),
    entities,
    receipts: receiptsRows.rows.map(r => ({
      client_uuid: r.entity_uuid,
      receipt_no: r.receipt_no,
      processed_at: new Date(r.processed_at).toISOString(),
    })),
    resolved_conflicts: [],
  };
}
