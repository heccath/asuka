// Service KYC — parcours Clients & KYC (Sprint 3–4, US-C-01 → 11).
// Toutes les requêtes passent par getDb() (transaction + RLS tenant/structure
// de la requête courante) ou getPrisma() avec filtre tenantId manuel.
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma, getTenantId } from '../db/context.js';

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
  zone?: string;
  structureId?: string;
  onboardingChannel?: 'en_ligne' | 'guichet' | 'agent';
}

/**
 * Crée un prospect : contrôle de gel (US-C-03), agence par zone (US-C-04) si
 * résoluble, statut kyc a_valider.
 */
export async function registerProspect(input: RegisterProspectInput): Promise<{ id: string }> {
  const prisma = getPrisma();
  const db = getDb();
  const tenantId = await getTenantId();

  const fullName = `${input.firstName} ${input.lastName}`.trim();
  const aml = await checkAml(fullName);

  // Agence par zone : première structure (agence) dont la zone correspond.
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

  const row = await prisma.client.create({
    data: {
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
    },
    select: { id: true },
  });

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
  structureId?: string | null;
}

export async function updateClient(
  clientId: string,
  input: UpdateClientInput
): Promise<{ id: string }> {
  const prisma = getPrisma();

  const existing = await prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true, firstName: true, lastName: true, phone: true, email: true, structureId: true },
  });
  if (!existing) throw new Error('Dossier client introuvable.');

  const patch: Record<string, unknown> = {};
  if (input.firstName !== undefined) patch.firstName = input.firstName;
  if (input.lastName !== undefined) patch.lastName = input.lastName;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.email !== undefined) patch.email = input.email;

  if (input.structureId !== undefined && input.structureId !== existing.structureId) {
    if (input.structureId === null) {
      patch.structureId = null;
    } else {
      const structure = await prisma.structure.findFirst({
        where: { id: input.structureId, type: 'agence' },
        select: { id: true },
      });
      if (!structure) {
        throw new Error("Agence introuvable pour l'affectation.");
      }
      patch.structureId = structure.id;
    }
  }

  if (Object.keys(patch).length > 0) {
    await prisma.client.update({
      where: { id: clientId },
      data: patch,
    });
  }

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
      firstName: (patch.firstName as string) ?? existing.firstName,
      lastName: (patch.lastName as string) ?? existing.lastName,
      phone: (patch.phone as string) ?? existing.phone,
      email: (patch.email as string | null) ?? existing.email,
      structureId: 'structureId' in patch ? (patch.structureId as string | null) : existing.structureId,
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

// ---------------------------------------------------------------------------
// Listes prospects / clients (back-office)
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
  const prisma = getPrisma();
  const rows = await prisma.client.findMany({
    where: {
      status: { in: statuses as never },
      deletedAt: null,
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
      status: true,
      kycStatus: true,
      structureId: true,
      structure: { select: { name: true } },
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(r => ({
    ...r,
    structureName: r.structure?.name ?? null,
    createdAt: new Date(r.createdAt),
  }));
}

/** File prospects (à qualifier) — gate prospects.lire. */
export async function listProspects(): Promise<KycListRow[]> {
  return listDossiers(['prospect', 'prospect_qualifie']);
}

/** Clients (KYC validé ou statut client) — gate clients.lire. */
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
 */
export async function decideKyc(input: DecideKycInput): Promise<{ id: string }> {
  const prisma = getPrisma();
  const db = getDb();

  const clientRow = await prisma.client.findUnique({
    where: { id: input.clientId },
    select: { id: true, kycStatus: true },
  });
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

  const actorRows = await db.execute<{ id: string }>(sql`SELECT app_current_user()::text AS id`);
  const actor = actorRows.rows[0]?.id;
  if (!actor) throw new Error('Acteur inconnu (contexte de requête).');

  const decisionAt = new Date();
  const motif = input.motif?.trim();

  if (input.decision === 'refuse') {
    if (!motif) throw new Error('Le motif du refus est obligatoire (opposable).');
    const tenantId = await getTenantId();
    await prisma.kycRefusal.create({
      data: {
        tenantId,
        clientId: input.clientId,
        refusedBy: actor,
        motif,
      },
    });
  }

  await prisma.client.update({
    where: { id: input.clientId },
    data: {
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
    },
  });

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
// Conversion prospect → client (US-C-08)
// ---------------------------------------------------------------------------
export async function convertToClient(clientId: string): Promise<{ id: string }> {
  const prisma = getPrisma();

  const row = await prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true, status: true, kycStatus: true },
  });
  if (!row) throw new Error('Dossier client introuvable.');
  if (row.status === 'client') throw new Error('Dossier déjà converti en client.');
  if (row.status !== 'prospect_qualifie' || row.kycStatus !== 'valide') {
    throw new Error(
      'Seul un prospect qualifié avec KYC validé peut être converti en client.'
    );
  }

  await prisma.client.update({
    where: { id: clientId },
    data: { status: 'client' },
  });

  await auditWrite({
    action: 'clients.converted',
    entityType: 'clients',
    entityId: clientId,
    after: { from: 'prospect_qualifie', to: 'client' },
  });

  return { id: clientId };
}
