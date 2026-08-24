// Service KYC — parcours Clients & KYC (Sprint 3–4, US-C-01 → 11).
// Toutes les requêtes passent par getDb() → transaction + RLS tenant/structure
// de la requête courante (ADR-003) : le scopage est dérivé, jamais filtré à la
// main. L'acteur d'audit est dérivé du contexte (app_current_user).
import { and, eq, inArray, sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { clients, kycRefusals, structures } from '../db/schema.js';

// ---------------------------------------------------------------------------
// Contrôle de gel des avoirs (US-C-03, security.md §8.4)
// ---------------------------------------------------------------------------
export interface AmlCheckResult {
  status: 'ok' | 'gel';
  match: boolean;
}

/**
 * Vérifie le prospect contre les listes de gel (sanctioned_persons, 0001).
 * Le socle applique une liste minimale — le branchement d'un fournisseur réel
 * (listes ONU/UE…) se fait ici, sans toucher au parcours (integrations.md §8).
 * Correspondance : nom (ILIKE) ou n° de pièce (document_no) — le téléphone
 * n'est pas dans la liste de gel : la vérification se fait sur l'identité.
 */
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

// ---------------------------------------------------------------------------
// Inscription en ligne (US-C-01, US-C-04)
// ---------------------------------------------------------------------------
export interface RegisterProspectInput {
  firstName: string;
  lastName: string;
  phone: string;
  email?: string;
  /** Zone déclarée → agence de rattachement (US-C-04). */
  zone?: string;
  /** Agence imposée (inscription guichet/agent) sinon dérivée de la zone. */
  structureId?: string;
  onboardingChannel?: 'en_ligne' | 'guichet' | 'agent';
}

/**
 * Crée un prospect : contrôle de gel (US-C-03), agence par zone (US-C-04) si
 * résoluble, statut kyc a_valider. La zone est déclarative — sans agence
 * correspondante, le dossier est créé **sans affectation** (0038) et pourra
 * être rattaché plus tard. Le téléphone est unique par tenant (contrainte
 * 0001) → une réinscription renvoie une erreur exploitable.
 */
export async function registerProspect(input: RegisterProspectInput): Promise<{ id: string }> {
  const db = getDb();
  const tenantId = await db
    .execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
    .then(r => r.rows[0]?.id);

  const fullName = `${input.firstName} ${input.lastName}`.trim();
  const aml = await checkAml(fullName);

  // Agence par zone : première structure (agence) dont la zone correspond.
  // Optionnel : sans correspondance (ou sans structureId imposé), le dossier
  // naît non affecté — jamais bloqué (0038).
  let structureId: string | null = input.structureId ?? null;
  if (!structureId) {
    structureId =
      (await db
        .execute<{ id: string }>(sql`
          SELECT id FROM structures
          WHERE type = 'agence'
            AND (${input.zone ?? ''} = '' OR zone = ${input.zone ?? null})
          ORDER BY (zone = ${input.zone ?? null}) DESC, created_at
          LIMIT 1
        `)
        .then(r => r.rows[0]?.id)) ?? null;
  }

  const [row] = await db
    .insert(clients)
    .values({
      tenantId,
      structureId,
      type: 'personne_physique',
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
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
    entityId: row.id,
    after: { phone: input.phone, amlStatus: aml.status, structureId },
  });

  return { id: row.id };
}

// ---------------------------------------------------------------------------
// Modification d'un dossier (identité + affectation d'agence)
// ---------------------------------------------------------------------------
export interface UpdateClientInput {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string | null;
  /** Agence de rattachement — null = désaffecter (0038). */
  structureId?: string | null;
}

/**
 * Met à jour les champs fournis d'un dossier (gate clients.modifier). Chaque
 * champ absent est inchangé ; structureId explicite à null désaffecte.
 * L'unicité du téléphone est garantie par la contrainte 0001 (→ conflit 409).
 */
export async function updateClient(
  clientId: string,
  input: UpdateClientInput
): Promise<{ id: string }> {
  const db = getDb();

  const [existing] = await db
    .select({
      id: clients.id,
      firstName: clients.firstName,
      lastName: clients.lastName,
      phone: clients.phone,
      email: clients.email,
      structureId: clients.structureId,
    })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!existing) throw new Error('Dossier client introuvable.');

  const patch: Partial<typeof clients.$inferInsert> = { updatedAt: new Date() };
  if (input.firstName !== undefined) patch.firstName = input.firstName;
  if (input.lastName !== undefined) patch.lastName = input.lastName;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.email !== undefined) patch.email = input.email;

  if (input.structureId !== undefined && input.structureId !== existing.structureId) {
    if (input.structureId === null) {
      patch.structureId = null;
    } else {
      // L'agence doit appartenir au tenant courant et être de type agence.
      const [structure] = await db
        .select({ id: structures.id })
        .from(structures)
        .where(and(eq(structures.id, input.structureId), eq(structures.type, 'agence')))
        .limit(1);
      if (!structure) {
        throw new Error("Agence introuvable pour l'affectation.");
      }
      patch.structureId = structure.id;
    }
  }

  await db.update(clients).set(patch).where(eq(clients.id, clientId));

  await auditWrite({
    action: 'clients.updated',
    entityType: 'clients',
    entityId: clientId,
    before: {
      firstName: existing.firstName,
      lastName: existing.lastName,
      phone: existing.phone,
      email: existing.email,
      structureId: existing.structureId,
    },
    after: {
      firstName: patch.firstName ?? existing.firstName,
      lastName: patch.lastName ?? existing.lastName,
      phone: patch.phone ?? existing.phone,
      email: patch.email ?? existing.email,
      structureId:
        'structureId' in patch ? (patch.structureId ?? null) : existing.structureId,
    },
  });

  return { id: clientId };
}

// ---------------------------------------------------------------------------
// Pièces d'identité (US-C-02) — OCR pré-rempli, validé par un humain
// ---------------------------------------------------------------------------
export interface AddDocumentInput {
  clientId: string;
  documentType: 'cni' | 'passeport' | 'justificatif_revenus' | 'contrat' | 'recu';
  storageRef: string;
  /** Données OCR (pré-remplissage — US-C-02) : nom, prénom, date de naissance… */
  ocrData?: Record<string, unknown>;
  validUntil?: string;
}

export async function addClientDocument(input: AddDocumentInput): Promise<{ id: string }> {
  const db = getDb();
  // Vérifie que le client existe et est visible (RLS) — sinon erreur 404.
  const existing = await db
    .select({ id: clients.id })
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1);
  if (existing.length === 0) throw new Error('Dossier client introuvable.');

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

// ---------------------------------------------------------------------------
// Listes prospects / clients (back-office) — prospects.lire / clients.lire
// ---------------------------------------------------------------------------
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
    .leftJoin(structures, eq(structures.id, clients.structureId))
    .where(and(sql`${clients.deletedAt} IS NULL`, inArray(clients.status, statuses as never)))
    .orderBy(sql`${clients.createdAt} desc`);
  return rows.map(r => ({ ...r, createdAt: new Date(r.createdAt) }));
}

/** File prospects (à qualifier) — gate prospects.lire. */
export async function listProspects(): Promise<KycListRow[]> {
  return listDossiers(['prospect', 'prospect_qualifie']);
}

/** Clients (KYC validé ou statut client) — gate clients.lire. Le passage au
 *  statut `client` dépend du premier contrat octroyé ; en pratique le dossier
 *  `prospect_qualifie` (KYC validé) constitue déjà la base opérationnelle. */
export async function listClients(): Promise<KycListRow[]> {
  return listDossiers(['client', 'prospect_qualifie']);
}

// ---------------------------------------------------------------------------
// Décision KYC de l'agent (US-C-05 → 07)
// ---------------------------------------------------------------------------
export type KycDecision = 'valide' | 'pieces_demandees' | 'refuse';

export interface DecideKycInput {
  clientId: string;
  decision: KycDecision;
  motif?: string;
}

/**
 * Applique la décision de l'agent : kyc_checks tracé + mise à jour du dossier.
 *  - valide           → kyc_status 'valide', status 'prospect_qualifie',
 *                        kyc_validated_at posé (activation US-C-08 en aval) ;
 *  - pieces_demandees → kyc_status 'pieces_demandees' (US-C-06, relance SMS) ;
 *  - refuse           → kyc_status 'refuse', refus motivé opposable
 *                        (US-C-07, kyc_refusals tracé).
 * Une pièce d'identité expirée bloque la validation (US-C-06).
 */
export async function decideKyc(input: DecideKycInput): Promise<{ id: string }> {
  const db = getDb();

  const [clientRow] = await db
    .select({ id: clients.id, kycStatus: clients.kycStatus })
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1);
  if (!clientRow) throw new Error('Dossier client introuvable.');
  if (clientRow.kycStatus === 'valide') throw new Error('KYC déjà validé.');

  if (input.decision === 'valide') {
    // Blocage si une pièce d'identité obligatoire est expirée (US-C-06).
    const expired = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM client_documents
      WHERE client_id = ${input.clientId}::uuid
        AND document_type IN ('cni', 'passeport')
        AND valid_until IS NOT NULL
        AND valid_until < CURRENT_DATE
    `);
    if (expired.rows[0].n > 0) {
      throw new Error("Pièce d'identité expirée : renouvellement requis avant validation.");
    }
  }

  const actor = await db
    .execute<{ id: string }>(sql`SELECT app_current_user()::text AS id`)
    .then(r => r.rows[0]?.id);
  if (!actor) throw new Error('Acteur inconnu (contexte de requête).');

  const decisionAt = new Date();
  const motif = input.motif?.trim();

  if (input.decision === 'refuse') {
    if (!motif) throw new Error('Le motif du refus est obligatoire (opposable).');
    await db.insert(kycRefusals).values({
      tenantId: (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`))
        .rows[0].id,
      clientId: input.clientId,
      refusedBy: actor,
      motif,
    });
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
      status: input.decision === 'valide' ? 'prospect_qualifie' : clients.status,
      kycValidatedAt: input.decision === 'valide' ? decisionAt : clients.kycValidatedAt,
      kycRefusalMotif: input.decision === 'refuse' ? motif : clients.kycRefusalMotif,
      kycDecidedBy: actor,
      kycDecidedAt: decisionAt,
    })
    .where(eq(clients.id, input.clientId));

  // kyc_checks — historique tracé (décision + motif opposable US-C-07).
  await db.execute(sql`
    INSERT INTO kyc_checks (client_id, checked_by, decision, motif, aml_status, decision_at)
    VALUES (${input.clientId}::uuid, ${actor}::uuid, ${input.decision},
            ${input.motif ?? null}, 'ok', ${decisionAt.toISOString()})
  `);

  await auditWrite({
    action: `kyc.${input.decision}`,
    entityType: 'clients',
    entityId: input.clientId,
    after: { decision: input.decision, motif: input.motif ?? null },
  });

  return { id: input.clientId };
}

// ---------------------------------------------------------------------------
// Conversion prospect → client (US-C-08) — le lien du cycle de vie : un client
// est TOUJOURS un prospect qualifié converti (hors imports de migration).
// ---------------------------------------------------------------------------

/**
 * Active le dossier : prospect_qualifié (KYC validé) → client. Refusé pour
 * tout autre statut — la création directe de « clients » n'existe pas dans
 * le système (canal en ligne/guichet/agent naît prospect ; l'import CSV
 * constitue la seule porte d'entrée directe).
 */
export async function convertToClient(clientId: string): Promise<{ id: string }> {
  const db = getDb();

  const [row] = await db
    .select({ id: clients.id, status: clients.status, kycStatus: clients.kycStatus })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!row) throw new Error('Dossier client introuvable.');
  if (row.status === 'client') throw new Error('Dossier déjà converti en client.');
  if (row.status !== 'prospect_qualifie' || row.kycStatus !== 'valide') {
    throw new Error(
      'Seul un prospect qualifié avec KYC validé peut être converti en client.'
    );
  }

  await db
    .update(clients)
    .set({ status: 'client', updatedAt: new Date() })
    .where(eq(clients.id, clientId));

  await auditWrite({
    action: 'clients.converted',
    entityType: 'clients',
    entityId: clientId,
    after: { from: 'prospect_qualifie', to: 'client' },
  });

  return { id: clientId };
}
