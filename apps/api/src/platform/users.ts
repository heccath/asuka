// Service plateforme — gestion des utilisateurs par le super admin (Phase E3,
// migration 0019). Fonctions SQL SECURITY DEFINER + audit motivé. La
// « suppression » est une désactivation définitive (status 'desactive' +
// révocation des sessions) — l'audit immuable interdit le DELETE physique.
//
// HYBRIDE Drizzle/Prisma : converti vers Prisma pour valider le pattern.
// Les appels SQL brut (fonctions SECURITY DEFINER) utilisent prisma.$queryRaw.
import { randomBytes } from 'crypto';

import { hashPassword } from '../auth/password.js';
import { auditWrite } from '../db/audit.js';
import { getPrisma } from '../db/context.js';

import { PlatformError, raiseSqlError } from './onboarding.js';

export interface PlatformUserRow {
  id: string;
  email: string;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  level: string;
  status: string;
  tenantId: string | null;
  tenantCode: string | null;
  roleCodes: string[];
}

export interface CreatePlatformUserInput {
  email: string;
  firstName?: string;
  lastName?: string;
  password?: string;
  roleCode: string;
}

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours
const DUMMY_HASH = '$2a$12$invalidplaceholder0000000000000000000000000000000';

/** Tous les utilisateurs de la plateforme (tous tenants + comptes plateforme). */
export async function listPlatformUsers(operatorId: string): Promise<PlatformUserRow[]> {
  const prisma = getPrisma();
  try {
    const rows = await prisma.$queryRaw<{
      id: string;
      email: string;
      phone: string | null;
      firstName: string | null;
      lastName: string | null;
      level: string;
      status: string;
      tenantId: string | null;
      tenantCode: string | null;
      roleCodes: string[];
    }[]>`
      SELECT id, email, phone, first_name AS "firstName", last_name AS "lastName",
             level, status, tenant_id AS "tenantId",
             tenant_code AS "tenantCode", role_codes AS "roleCodes"
      FROM app_platform_list_users(${operatorId}::uuid)
    `;
    return rows.map(r => ({
      id: String(r.id),
      email: String(r.email),
      phone: r.phone == null ? null : String(r.phone),
      firstName: r.firstName == null ? null : String(r.firstName),
      lastName: r.lastName == null ? null : String(r.lastName),
      level: String(r.level),
      status: String(r.status),
      tenantId: r.tenantId == null ? null : String(r.tenantId),
      tenantCode: r.tenantCode == null ? null : String(r.tenantCode),
      roleCodes: Array.isArray(r.roleCodes) ? r.roleCodes : [],
    }));
  } catch (err) {
    raiseSqlError(err);
  }
}

/** Crée un compte plateforme (super_admin | support) — retourne l'id. */
export async function createPlatformUser(
  operatorId: string,
  input: CreatePlatformUserInput
): Promise<string> {
  const prisma = getPrisma();
  const isInvite = !input.password || input.password.length === 0;

  // Si password fourni → flux SQL existant (rétrocompatibilité)
  if (!isInvite) {
    try {
      const [row] = await prisma.$queryRaw<{ id: string }[]>`
        SELECT app_platform_create_user(
          ${operatorId}::uuid, ${input.email},
          ${await hashPassword(input.password!)}, ${input.roleCode},
          ${input.firstName ?? null}, ${input.lastName ?? null}
        ) AS id
      `;
      return row?.id ?? '';
    } catch (err) {
      raiseSqlError(err);
    }
    throw new PlatformError('Création impossible.', 500, 'platform_error');
  }

  // Mode invitation : insertion directe + token (Prisma CRUD)
  const roleRow = await prisma.role.findFirst({
    where: {
      tenantId: null,
      code: input.roleCode,
    },
    select: { id: true },
  });

  if (!roleRow) {
    throw new PlatformError(`Rôle plateforme introuvable : ${input.roleCode}`, 400, 'bad_request');
  }

  const inviteToken = randomBytes(32).toString('hex');
  const inviteExpiresAt = new Date(Date.now() + INVITE_TTL_MS);

  const inserted = await prisma.user.create({
    data: {
      tenantId: null,
      structureId: null,
      level: 'plateforme',
      email: input.email.toLowerCase(),
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      passwordHash: DUMMY_HASH,
      inviteToken,
      inviteExpiresAt,
      status: 'actif',
    },
    select: { id: true },
  });

  await prisma.userRole.create({
    data: { userId: inserted.id, roleId: roleRow.id },
  });

  await auditWrite({
    action: 'platform.user_invited',
    entityType: 'users',
    entityId: inserted.id,
    after: { email: input.email.toLowerCase(), role: input.roleCode, invited: true },
  });

  // TODO: envoyer l'email d'invitation (pour l'instant log console)
  console.log(`[INVITE] Lien d'invitation pour ${input.email} : /invite?token=${inviteToken}`);

  return inserted.id;
}

/** Désactive définitivement un utilisateur (motif obligatoire, RG-2/RG-3). */
export async function disablePlatformUser(
  operatorId: string,
  userId: string,
  motif: string
): Promise<void> {
  const prisma = getPrisma();
  try {
    await prisma.$executeRaw`
      SELECT app_platform_disable_user(${operatorId}::uuid, ${userId}::uuid, ${motif})
    `;
  } catch (err) {
    raiseSqlError(err);
  }
}
