// Service KYC — parcours Clients & KYC (Sprint 3–4, US-C-01 → 11).
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { desc, eq, inArray, sql } from 'drizzle-orm';

import { normalizePhone } from '../common/phone.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { clientConsents, clients, kycRefusals, structures } from '../db/schema.js';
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
  /** RGPD (phase 6, fin-A4a) : version de la mention d'information acceptée.
   *  Requis pour l'inscription en ligne (collecte directe auprès de la
   *  personne) ; optionnel au guichet/agent, où le consentement est recueilli
   *  autrement (processus papier/verbal, hors de ce chantier). */
  consentVersion?: string;
}

export async function registerProspect(input: RegisterProspectInput): Promise<{ id: string }> {
  const db = getDb();
  const phone = requirePhone(input.phone);
  const onboardingChannel = input.onboardingChannel ?? 'en_ligne';
  // `consentVersion` n'est PAS imposé ici : ce service est aussi appelé
  // directement par les chantiers guichet/agent et par les suites de tests
  // (fixtures) qui n'ont pas à simuler la mention d'information. L'exigence
  // (requis pour le canal en ligne) vit dans le contrôleur HTTP public
  // (`kyc.controller.ts`), seul point d'entrée réellement « collecte directe
  // auprès de la personne » que le RGPD vise ici.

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

  // Référence lisible, distincte de l'UUID interne (migration 0120, même
  // convention que account_no/contract_no).
  const clientNoRow = await db.execute<{ n: string }>(
    sql`SELECT nextval('client_no_seq')::text AS n`
  );
  const clientNo = `CL-${String(clientNoRow.rows[0].n).padStart(8, '0')}`;

  const inserted = await db
    .insert(clients)
    .values({
      clientNo,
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
      onboardingChannel,
    })
    .returning({ id: clients.id });

  if (input.consentVersion?.trim()) {
    await db.insert(clientConsents).values({
      clientId: inserted[0].id,
      purpose: 'collecte_donnees',
      legalBasis: 'consentement',
      version: input.consentVersion.trim(),
      granted: true,
    });
  }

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
  // Phase 7 (fin-B6) : avant cette phase, `storage_ref` était un simple
  // texte jamais validé — ni type ni taille de fichier n'étaient contrôlés
  // nulle part. Facultatifs ici (pour ne pas casser les appelants
  // back-office existants qui ne les passent pas) mais VALIDÉS dès qu'ils
  // sont transmis — en particulier systématiquement par le dépôt
  // self-service client (kyc.controller.ts / client-portal), seul point
  // d'entrée qui les rend obligatoires.
  mimeType?: string;
  sizeBytes?: number;
}

/** image/jpeg, image/png, application/pdf — pièces d'identité/justificatifs usuels. */
export const ALLOWED_DOCUMENT_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
/** 5 Mo — généreux pour une photo de pièce d'identité, sans autoriser un fichier arbitraire. */
export const MAX_DOCUMENT_SIZE_BYTES = 5 * 1024 * 1024;

export async function addClientDocument(input: AddDocumentInput): Promise<{ id: string }> {
  if (input.mimeType !== undefined && !ALLOWED_DOCUMENT_MIME_TYPES.includes(input.mimeType)) {
    throw new HttpError(
      `Type de fichier non autorisé (${ALLOWED_DOCUMENT_MIME_TYPES.join(', ')} uniquement).`,
      422,
      'unsupported_media_type'
    );
  }
  if (
    input.sizeBytes !== undefined &&
    (!Number.isFinite(input.sizeBytes) ||
      input.sizeBytes <= 0 ||
      input.sizeBytes > MAX_DOCUMENT_SIZE_BYTES)
  ) {
    throw new HttpError(
      `Fichier trop volumineux (${MAX_DOCUMENT_SIZE_BYTES / (1024 * 1024)} Mo maximum).`,
      422,
      'payload_too_large'
    );
  }
  const db = getDb();
  const rows = await db.execute<{ id: string }>(sql`
    INSERT INTO client_documents (client_id, document_type, storage_ref, ocr_data, valid_until, mime_type, size_bytes)
    VALUES (${input.clientId}::uuid, ${input.documentType}, ${input.storageRef},
            ${JSON.stringify(input.ocrData ?? {})}::jsonb,
            ${input.validUntil ? input.validUntil : null}::date,
            ${input.mimeType ?? null}, ${input.sizeBytes ?? null})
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
  clientNo: string;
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

// Phase 9 (fin-F3) : avant cette phase, cette liste n'était bornée par
// aucune limite — un SELECT complet quel que soit le nombre de dossiers.
const DEFAULT_LIST_LIMIT = 200;
const MAX_LIST_LIMIT = 500;

async function listDossiers(
  statuses: string[],
  opts: { limit?: number; offset?: number } = {}
): Promise<KycListRow[]> {
  const db = getDb();
  const limit = Math.min(
    opts.limit && opts.limit > 0 ? opts.limit : DEFAULT_LIST_LIMIT,
    MAX_LIST_LIMIT
  );
  const offset = opts.offset && opts.offset > 0 ? opts.offset : 0;
  const rows = await db
    .select({
      id: clients.id,
      clientNo: clients.clientNo,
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
    .where(inArray(clients.status, statuses as never))
    .orderBy(desc(clients.createdAt))
    .limit(limit)
    .offset(offset);
  return rows.map(r => ({ ...r, createdAt: new Date(r.createdAt) }));
}

export async function listProspects(opts?: {
  limit?: number;
  offset?: number;
}): Promise<KycListRow[]> {
  return listDossiers(['prospect', 'prospect_qualifie'], opts);
}

export async function listClients(opts?: {
  limit?: number;
  offset?: number;
}): Promise<KycListRow[]> {
  return listDossiers(['client', 'prospect_qualifie'], opts);
}

export type KycDecision = 'valide' | 'pieces_demandees' | 'refuse';

export interface DecideKycInput {
  clientId: string;
  decision: KycDecision;
  motif?: string;
  // Revue renforcée (phase 6, CONF-LCB01-05) : confirmation explicite de
  // l'agent qu'il a appliqué la vigilance renforcée (vérification
  // d'origine des fonds, bénéficiaire effectif...) avant de valider un
  // dossier `vigilance_renforcee`/`ppe`. Absent par défaut : un simple
  // oubli ne doit jamais valider silencieusement un dossier à risque élevé.
  enhancedReviewConfirmed?: boolean;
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
    // Revue renforcée (phase 6) : vigilance renforcée / PPE exige une
    // confirmation explicite — sans ça, un dossier à risque élevé se
    // validerait comme n'importe quel autre. `checkAml` ne détecte que les
    // sanctions (gel) ; vigilance_renforcee/ppe sont des classifications
    // manuelles portées par `clients.aml_status` (voir reclassifyAmlStatus
    // ci-dessous), donc on ne regarde que le statut en base.
    if (
      (amlOnFile === 'vigilance_renforcee' || amlOnFile === 'ppe') &&
      !input.enhancedReviewConfirmed
    ) {
      throw new HttpError(
        'Vigilance renforcée requise : confirmez la revue renforcée (origine des fonds, bénéficiaire effectif) avant de valider ce dossier.',
        422,
        'enhanced_review_required'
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

export interface ClassifyAmlInput {
  clientId: string;
  status: 'ok' | 'vigilance_renforcee' | 'ppe' | 'gel';
  motif: string;
}

/**
 * Classification LCB-FT manuelle (phase 6, CONF-LCB01-05) — avant cette
 * phase, `clients.aml_status` ne se mettait jamais à jour via l'application
 * (seul le SQL direct, dans les tests, le faisait) : aucune route n'existait
 * pour qu'un agent conformité classe un client PPE ou sous vigilance
 * renforcée, ni pour lever un gel. Trace systématique dans l'audit — le
 * motif n'est pas optionnel : une classification LCB-FT doit toujours être
 * justifiée (opposable, comme le refus KYC).
 */
export async function classifyAmlStatus(input: ClassifyAmlInput): Promise<{ id: string }> {
  const db = getDb();
  if (!input.motif.trim()) {
    throw new HttpError('Le motif de la classification est obligatoire.', 400, 'bad_request');
  }
  const row = await db
    .select({ id: clients.id, amlStatus: clients.amlStatus })
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1);
  if (!row[0]) throw new HttpError('Dossier client introuvable.', 404, 'not_found');

  await db
    .update(clients)
    .set({ amlStatus: input.status, amlCheckedAt: new Date() })
    .where(eq(clients.id, input.clientId));

  await auditWrite({
    action: `kyc.aml_classified.${input.status}`,
    entityType: 'clients',
    entityId: input.clientId,
    before: { amlStatus: row[0].amlStatus },
    after: { amlStatus: input.status, motif: input.motif },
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
