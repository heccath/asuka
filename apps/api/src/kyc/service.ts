// Service KYC — parcours Clients & KYC (Sprint 3–4, US-C-01 → 11).
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { eq, inArray, sql } from 'drizzle-orm';

import { normalizePhone } from '../common/phone.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { clients, kycRefusals, structures } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

/** Téléphone au format E.164, ou 400 : une saisie illisible est refusée plutôt
 *  que stockée sous une forme qui contournerait l'unicité (V-02). */
function requirePhone(raw: string): string {
  const phone = normalizePhone(raw);
  if (!phone) {
    throw new HttpError(
      'Téléphone invalide : saisissez le numéro avec son indicatif (ex. +221 77 123 45 67).',
      400,
      'bad_request'
    );
  }
  return phone;
}

export interface AmlCheckResult {
  status: 'ok' | 'gel';
  match: boolean;
}

export async function checkAml(fullName: string, documentNo?: string): Promise<AmlCheckResult> {
  const db = getDb();
  const rows = await db.execute<Record<string, unknown>>(sql`
    SELECT 1 FROM sanctioned_persons
    WHERE (COALESCE(${documentNo ?? null}, '') <> '' AND document_no = ${documentNo ?? null})
       OR name ILIKE '%' || ${fullName} || '%'
    LIMIT 1
  `);
  return { status: rows.rows.length > 0 ? 'gel' : 'ok', match: rows.rows.length > 0 };
}

export interface RegisterProspectInput {
  firstName: string;
  lastName: string;
  phone: string;
  email?: string;
  zone?: string;
  structureId?: string;
  onboardingChannel?: 'en_ligne' | 'guichet' | 'agent';
}

export async function registerProspect(input: RegisterProspectInput): Promise<{ id: string }> {
  const db = getDb();
  const phone = requirePhone(input.phone);

  const fullName = `${input.firstName} ${input.lastName}`.trim();
  const aml = await checkAml(fullName);

  let structureId: string | null = input.structureId ?? null;
  if (!structureId) {
    const zoneRows = await db.execute<{ id: string }>(sql`
      SELECT id FROM structures
      WHERE type = 'agence'
        AND (${input.zone ?? ''} = '' OR zone = ${input.zone ?? null})
      ORDER BY (zone = ${input.zone ?? null}) DESC, created_at
      LIMIT 1
    `);
    structureId = zoneRows.rows[0]?.id ?? null;
  }

  const inserted = await db
    .insert(clients)
    .values({
      structureId,
      type: 'personne_physique',
      firstName: input.firstName,
      lastName: input.lastName,
      phone,
      email: input.email ?? null,
      status: 'prospect',
      kycStatus: 'a_valider',
      amlStatus: aml.status,
      amlCheckedAt: new Date(),
      onboardingChannel: input.onboardingChannel ?? 'en_ligne',
    })
    .returning({ id: clients.id });

  await auditWrite({
    action: 'clients.register_prospect',
    entityType: 'clients',
    entityId: inserted[0].id,
    after: { phone, amlStatus: aml.status, structureId },
  });

  return { id: inserted[0].id };
}

export interface UpdateClientInput {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string | null;
  structureId?: string | null;
}

export async function updateClient(
  clientId: string,
  input: UpdateClientInput
): Promise<{ id: string }> {
  const db = getDb();
  const existing = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
  if (!existing[0]) throw new HttpError('Dossier client introuvable.', 404, 'not_found');

  if (input.structureId !== undefined && input.structureId !== existing[0].structureId) {
    if (input.structureId !== null) {
      const structure = await db
        .select({ id: structures.id })
        .from(structures)
        .where(eq(structures.id, input.structureId))
        .limit(1);
      if (!structure[0])
        throw new HttpError("Agence introuvable pour l'affectation.", 404, 'not_found');
    }
  }

  const patch: Record<string, unknown> = {};
  if (input.firstName !== undefined) patch.firstName = input.firstName;
  if (input.lastName !== undefined) patch.lastName = input.lastName;
  const phone = input.phone !== undefined ? requirePhone(input.phone) : undefined;
  if (phone !== undefined) patch.phone = phone;
  if (input.email !== undefined) patch.email = input.email;
  if (input.structureId !== undefined) patch.structureId = input.structureId;

  if (Object.keys(patch).length > 0) {
    await db.update(clients).set(patch).where(eq(clients.id, clientId));
  }

  await auditWrite({
    action: 'clients.updated',
    entityType: 'clients',
    entityId: clientId,
    before: {
      firstName: existing[0].firstName,
      lastName: existing[0].lastName,
      phone: existing[0].phone,
      email: existing[0].email,
      structureId: existing[0].structureId,
    },
    after: {
      firstName: input.firstName,
      lastName: input.lastName,
      phone,
      email: input.email,
      structureId: input.structureId,
    },
  });

  return { id: clientId };
}

export interface AddDocumentInput {
  clientId: string;
  documentType: 'cni' | 'passeport' | 'justificatif_revenus' | 'contrat' | 'recu';
  storageRef: string;
  ocrData?: Record<string, unknown>;
  validUntil?: string;
}

export async function addClientDocument(input: AddDocumentInput): Promise<{ id: string }> {
  const db = getDb();
  const rows = await db.execute<{ id: string }>(sql`
    INSERT INTO client_documents (client_id, document_type, storage_ref, ocr_data, valid_until)
    VALUES (${input.clientId}::uuid, ${input.documentType}, ${input.storageRef},
            ${JSON.stringify(input.ocrData ?? {})}::jsonb,
            ${input.validUntil ? input.validUntil : null}::date)
    RETURNING id
  `);

  await auditWrite({
    action: 'clients.add_document',
    entityType: 'clients',
    entityId: input.clientId,
    after: { documentType: input.documentType, storageRef: input.storageRef },
  });

  return { id: rows.rows[0].id };
}

export interface KycListRow {
  id: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  kycStatus: string | null;
  structureId: string | null;
  structureName: string | null;
  createdAt: Date;
}

async function listDossiers(statuses: string[]): Promise<KycListRow[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: clients.id,
      firstName: clients.firstName,
      lastName: clients.lastName,
      phone: clients.phone,
      email: clients.email,
      status: clients.status,
      kycStatus: clients.kycStatus,
      structureId: clients.structureId,
      structureName: structures.name,
      createdAt: clients.createdAt,
    })
    .from(clients)
    .leftJoin(structures, eq(clients.structureId, structures.id))
    .where(inArray(clients.status, statuses as never));
  return rows.map(r => ({ ...r, createdAt: new Date(r.createdAt) }));
}

export async function listProspects(): Promise<KycListRow[]> {
  return listDossiers(['prospect', 'prospect_qualifie']);
}

export async function listClients(): Promise<KycListRow[]> {
  return listDossiers(['client', 'prospect_qualifie']);
}

export type KycDecision = 'valide' | 'pieces_demandees' | 'refuse';

export interface DecideKycInput {
  clientId: string;
  decision: KycDecision;
  motif?: string;
}

export async function decideKyc(input: DecideKycInput): Promise<{ id: string }> {
  const db = getDb();
  const clientRow = await db
    .select({
      id: clients.id,
      kycStatus: clients.kycStatus,
      amlStatus: clients.amlStatus,
      firstName: clients.firstName,
      lastName: clients.lastName,
    })
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1);
  if (!clientRow[0]) throw new HttpError('Dossier client introuvable.', 404, 'not_found');
  if (clientRow[0].kycStatus === 'valide') throw new HttpError('KYC déjà validé.', 409, 'conflict');

  // Statut LCB-FT réellement porté par le dossier (C-04) : il est inscrit dans
  // l'historique des décisions, plus un « ok » codé en dur.
  const amlOnFile = clientRow[0].amlStatus;

  if (input.decision === 'valide') {
    // Gel des avoirs (C-03) : un dossier gelé ne peut pas être validé. On re-vérifie
    // aussi la liste maintenant : une personne ajoutée aux sanctions APRÈS
    // l'inscription est bloquée au moment de la décision.
    const fresh = await checkAml(
      `${clientRow[0].firstName ?? ''} ${clientRow[0].lastName ?? ''}`.trim()
    );
    if (amlOnFile === 'gel' || fresh.status === 'gel') {
      throw new HttpError(
        'Gel des avoirs : la validation est impossible tant que la mesure n’est pas levée par la conformité.',
        409,
        'aml_gel'
      );
    }
    const expired = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM client_documents
      WHERE client_id = ${input.clientId}::uuid
        AND document_type IN ('piece_identite', 'cni', 'passeport')
        AND valid_until IS NOT NULL
        AND valid_until < CURRENT_DATE
    `);
    if (expired.rows[0].n > 0) {
      throw new HttpError(
        "Pièce d'identité expirée : renouvellement requis avant validation.",
        422,
        'document_expired'
      );
    }
    // BUG-2-001 (campagne 2) : la validation du dossier vaut vérification des
    // pièces jointes — sans cela l'éligibilité crédit (pièce 'valide' exigée
    // par US-C-06/13) reste bloquée pour tout dossier qualifié via l'API.
    await db.execute(sql`
      UPDATE client_documents
      SET status = 'valide'
      WHERE client_id = ${input.clientId}::uuid
        AND status = 'a_verifier'
    `);
  }

  const actorRows = await db.execute<{ id: string }>(sql`SELECT app_current_user()::text AS id`);
  const actor = actorRows.rows[0]?.id;
  if (!actor) throw new Error('Acteur inconnu (contexte de requête).');

  const decisionAt = new Date();
  const motif = input.motif?.trim();

  if (input.decision === 'refuse') {
    if (!motif)
      throw new HttpError('Le motif du refus est obligatoire (opposable).', 400, 'bad_request');

    await db.insert(kycRefusals).values({ clientId: input.clientId, refusedBy: actor, motif });
  }

  await db
    .update(clients)
    .set({
      kycStatus:
        input.decision === 'valide'
          ? 'valide'
          : input.decision === 'refuse'
            ? 'refuse'
            : 'pieces_demandees',
      status: input.decision === 'valide' ? 'prospect_qualifie' : undefined,
      kycValidatedAt: input.decision === 'valide' ? decisionAt : undefined,
      kycRefusalMotif: input.decision === 'refuse' ? motif : undefined,
      kycDecidedBy: actor,
      kycDecidedAt: decisionAt,
    })
    .where(eq(clients.id, input.clientId));

  // kyc_checks — historique tracé (décision + motif opposable US-C-07).
  await db.execute(sql`
    INSERT INTO kyc_checks (client_id, checked_by, decision, motif, aml_status, decision_at)
    VALUES (${input.clientId}::uuid, ${actor}::uuid, ${input.decision},
            ${input.motif ?? null}, ${amlOnFile}::aml_status, ${decisionAt.toISOString()})
  `);

  await auditWrite({
    action: `kyc.${input.decision}`,
    entityType: 'clients',
    entityId: input.clientId,
    after: { decision: input.decision, motif: input.motif ?? null },
  });

  return { id: input.clientId };
}

export async function convertToClient(clientId: string): Promise<{ id: string }> {
  const db = getDb();
  const row = await db
    .select({
      id: clients.id,
      status: clients.status,
      kycStatus: clients.kycStatus,
      amlStatus: clients.amlStatus,
    })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!row[0]) throw new HttpError('Dossier client introuvable.', 404, 'not_found');
  // Gel des avoirs (C-03) : aucune conversion en client sous mesure de gel.
  if (row[0].amlStatus === 'gel') {
    throw new HttpError(
      'Gel des avoirs : la conversion en client est impossible tant que la mesure n’est pas levée.',
      409,
      'aml_gel'
    );
  }
  if (row[0].status === 'client')
    throw new HttpError('Dossier déjà converti en client.', 409, 'conflict');
  if (row[0].status !== 'prospect_qualifie' || row[0].kycStatus !== 'valide') {
    throw new HttpError(
      'Seul un prospect qualifié avec KYC validé peut être converti en client.',
      409,
      'conflict'
    );
  }

  await db.update(clients).set({ status: 'client' }).where(eq(clients.id, clientId));

  await auditWrite({
    action: 'clients.converted',
    entityType: 'clients',
    entityId: clientId,
    after: { from: 'prospect_qualifie', to: 'client' },
  });

  return { id: clientId };
}
