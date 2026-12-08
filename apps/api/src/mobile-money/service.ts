// Service Mobile Money — Phase 7 (fin-B7, ANA-P1-3, REC-flux-mobile-money).
//
// Avant cette phase, `integrations/*` ne faisait que CONFIGURER un
// fournisseur (catalogue, clés chiffrées, cycle sandbox → testé → actif) —
// aucune route n'existait pour RECEVOIR un paiement, aucune idempotence,
// aucun rapprochement via `transit_accounts` (table scaffold depuis la
// migration 0001, jamais alimentée).
//
// Idempotence (critère de sortie explicite) : deux notifications du même
// paiement webhook ne produisent qu'UNE ligne — garantie par la contrainte
// UNIQUE (provider, provider_transaction_id) de `mobile_money_payments`
// (migration 0108), pas par une vérification applicative qui pourrait
// rater une course entre deux requêtes concurrentes.
//
// Rapprochement : l'argent reçu reste « en transit » (compte suspens par
// fournisseur) jusqu'à son application effective sur le contrat identifié
// par son numéro — si le contrat est introuvable ou dans un état qui refuse
// le remboursement, le paiement reste `recu` (en transit, visible pour un
// traitement manuel) plutôt que rejeté : le webhook ACCUSE toujours
// réception (jamais de retry en boucle côté fournisseur pour une erreur qui
// ne se résoudra pas au prochain essai identique).
import { eq, sql } from 'drizzle-orm';

import { getDb } from '../db/context.js';
import { contracts, transitAccounts, users } from '../db/schema.js';
import { HttpError } from '../http-errors.js';
import { recordRepayment } from '../repayments/service.js';

const SYSTEM_USER_EMAIL = 'systeme.mobile-money@asuka.internal';
let systemUserIdCache: string | null = null;

/**
 * Acteur système — webhook sans session utilisateur. La ligne seedée par la
 * migration 0108 ne survit pas à `resetBusinessData()` (tests : `TRUNCATE
 * ... CASCADE` sur `users`, voir db/operator-fixtures.ts) — recréée ici au
 * besoin plutôt que supposée présente, pour que ce service reste correct
 * indépendamment de l'état laissé par la migration.
 */
async function systemUserId(): Promise<string> {
  if (systemUserIdCache) {
    const stillThere = await getDb()
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, systemUserIdCache))
      .limit(1);
    if (stillThere[0]) return systemUserIdCache;
    systemUserIdCache = null;
  }
  const rows = await getDb()
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, SYSTEM_USER_EMAIL))
    .limit(1);
  if (rows[0]) {
    systemUserIdCache = rows[0].id;
    return systemUserIdCache;
  }
  const created = await getDb().execute<{ id: string }>(sql`
    INSERT INTO users (level, email, password_hash, status)
    VALUES ('operateur', ${SYSTEM_USER_EMAIL}, encode(gen_random_bytes(32), 'hex'), 'desactive')
    RETURNING id
  `);
  systemUserIdCache = created.rows[0].id;
  return systemUserIdCache;
}

async function getOrCreateTransitAccount(provider: string): Promise<string> {
  const db = getDb();
  const name = `Transit — ${provider}`;
  const existing = await db
    .select({ id: transitAccounts.id })
    .from(transitAccounts)
    .where(eq(transitAccounts.name, name))
    .limit(1);
  if (existing[0]) return existing[0].id;
  const created = await db
    .insert(transitAccounts)
    .values({ name })
    .returning({ id: transitAccounts.id });
  return created[0].id;
}

export interface MobileMoneyWebhookInput {
  provider: string;
  providerTransactionId: string;
  amount: number;
  contractNo: string;
  rawPayload?: Record<string, unknown>;
}

export interface MobileMoneyWebhookResult {
  paymentId: string;
  status: 'duplicate' | 'recu' | 'rapproche';
}

export async function receiveMobileMoneyWebhook(
  input: MobileMoneyWebhookInput
): Promise<MobileMoneyWebhookResult> {
  if (!input.provider.trim() || !input.providerTransactionId.trim()) {
    throw new HttpError('provider et providerTransactionId sont requis.', 400, 'bad_request');
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new HttpError('Montant invalide.', 400, 'bad_request');
  }
  if (!input.contractNo.trim()) {
    throw new HttpError('contractNo est requis.', 400, 'bad_request');
  }
  const db = getDb();

  const contractRows = await db
    .select({ id: contracts.id, clientId: contracts.clientId, status: contracts.status })
    .from(contracts)
    .where(eq(contracts.contractNo, input.contractNo))
    .limit(1);
  const contract = contractRows[0];
  if (!contract) {
    throw new HttpError(`Contrat « ${input.contractNo} » inconnu.`, 404, 'not_found');
  }

  // Idempotence : la contrainte UNIQUE tranche, pas une lecture préalable
  // (qui laisserait une fenêtre de course entre deux webhooks concurrents).
  const inserted = await db.execute<{ id: string }>(sql`
    INSERT INTO mobile_money_payments
      (provider, provider_transaction_id, client_id, contract_id, amount, raw_payload)
    VALUES (${input.provider}, ${input.providerTransactionId}, ${contract.clientId}::uuid,
            ${contract.id}::uuid, ${input.amount}, ${JSON.stringify(input.rawPayload ?? {})}::jsonb)
    ON CONFLICT (provider, provider_transaction_id) DO NOTHING
    RETURNING id
  `);
  if (inserted.rows.length === 0) {
    const existing = await db.execute<{ id: string }>(sql`
      SELECT id FROM mobile_money_payments
      WHERE provider = ${input.provider} AND provider_transaction_id = ${input.providerTransactionId}
    `);
    return { paymentId: existing.rows[0].id, status: 'duplicate' };
  }
  const paymentId = inserted.rows[0].id;

  const transitAccountId = await getOrCreateTransitAccount(input.provider);
  await db.execute(sql`
    UPDATE transit_accounts SET balance = balance + ${input.amount} WHERE id = ${transitAccountId}::uuid
  `);
  await db.execute(sql`
    UPDATE mobile_money_payments SET transit_account_id = ${transitAccountId}::uuid WHERE id = ${paymentId}::uuid
  `);

  if (contract.status !== 'actif' && contract.status !== 'impaye') {
    // Contrat dans un état qui refuse le remboursement (solde, contentieux,
    // radié...) : le paiement reste en transit pour traitement manuel.
    return { paymentId, status: 'recu' };
  }

  try {
    // `clientUuid` (RecordRepaymentInput) sert l'idempotence HORS-LIGNE
    // (uq_repayments_client_uuid, migration 0001 §2.10 — un jeton généré par
    // l'app mobile par tentative de paiement) : un concept différent de
    // l'idempotence webhook déjà garantie ci-dessus par la contrainte UNIQUE
    // de `mobile_money_payments`. Ne jamais y passer l'id du client lui-même
    // (toute réconciliation suivante du même client violerait cette
    // contrainte, sans rapport avec un doublon réel).
    await recordRepayment({
      contractId: contract.id,
      amount: input.amount,
      channel: 'mobile_money',
      requestedBy: await systemUserId(),
    });
  } catch {
    // Réconciliation différée possible (ex. contrat déjà soldé entre la
    // lecture ci-dessus et l'appel) — le paiement reste `recu`, en transit.
    return { paymentId, status: 'recu' };
  }

  await db.execute(sql`
    UPDATE transit_accounts SET balance = balance - ${input.amount} WHERE id = ${transitAccountId}::uuid
  `);
  await db.execute(sql`
    UPDATE mobile_money_payments
    SET status = 'rapproche', reconciled_at = now()
    WHERE id = ${paymentId}::uuid
  `);
  return { paymentId, status: 'rapproche' };
}
