// Controller groupes solidaires (E2 — point-systeme-complet.md) : constitution
// du groupe (3-20 membres, rôles), suivi (membres, cycles) et clôture.
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { count, eq, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { getDb, getTenantId } from '../db/context.js';
import { groupCycles, groupMembers, products, solidaryGroups } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

const MIN_MEMBERS = 3;
const MAX_MEMBERS = 20;

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'groupes', action);
  return req.auth.sub;
}

@Controller('api/v1/groups')
export class GroupsController {
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const db = getDb();
    const tenantId = await getTenantId();
    const rows = await db
      .select()
      .from(solidaryGroups)
      .where(eq(solidaryGroups.tenantId, tenantId));
    const result = [];
    for (const g of rows) {
      const mem = await db
        .select({ c: count() })
        .from(groupMembers)
        .where(eq(groupMembers.groupId, g.id));
      result.push({ ...g, members: mem[0]?.c ?? 0 });
    }
    return { groups: result };
  }

  @Get(':id')
  async detail(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const db = getDb();
    const group = await db.select().from(solidaryGroups).where(eq(solidaryGroups.id, id)).limit(1);
    if (!group[0]) throw new HttpError('Groupe introuvable.', 404, 'not_found');
    const members = await db.select().from(groupMembers).where(eq(groupMembers.groupId, id));
    const cycles = await db.select().from(groupCycles).where(eq(groupCycles.groupId, id));
    return { group: { ...group[0], members: members.length, memberRows: members, cycles } };
  }

  @Post()
  async create(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'creer');
    const db = getDb();
    const tenantId = await getTenantId();
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const productId = typeof body.productId === 'string' ? body.productId : '';
    const rawMembers = Array.isArray(body.members) ? body.members : [];
    if (!name) throw new HttpError('name est requis.', 400, 'bad_request');
    if (!productId) throw new HttpError('productId est requis.', 400, 'bad_request');
    if (rawMembers.length < MIN_MEMBERS || rawMembers.length > MAX_MEMBERS) {
      throw new HttpError(
        `Un groupe solidaire compte ${MIN_MEMBERS} à ${MAX_MEMBERS} membres.`,
        400,
        'bad_request'
      );
    }
    const memberIds = rawMembers.map(m =>
      typeof (m as { clientId?: unknown }).clientId === 'string'
        ? (m as { clientId: string }).clientId
        : ''
    );
    if (memberIds.some(m => !m) || new Set(memberIds).size !== memberIds.length) {
      throw new HttpError('Membres invalides ou en double.', 400, 'bad_request');
    }
    const product = await db.select().from(products).where(eq(products.id, productId)).limit(1);
    if (!product[0]) throw new HttpError('Produit introuvable.', 404, 'not_found');
    if (product[0].type !== 'credit_groupe') {
      throw new HttpError('Le produit doit être de type credit_groupe.', 400, 'bad_request');
    }
    const visible = await db.execute<{ id: string }>(
      sql`SELECT id FROM clients WHERE id = ANY(${memberIds}::uuid[])`
    );
    if (visible.rows.length !== memberIds.length) {
      throw new HttpError('Un membre est introuvable ou hors périmètre.', 400, 'bad_request');
    }
    const rules = JSON.stringify({
      taille_min: MIN_MEMBERS,
      taille_max: MAX_MEMBERS,
      caution_solidaire: true,
    });
    console.log('[GROUPS] creating group', { tenantId, name, productId });
    const created = await db.execute<{ id: string }>(
      sql`INSERT INTO solidary_groups (tenant_id, name, product_id, rules) VALUES (${tenantId}::uuid, ${name}, ${productId}::uuid, ${rules}::jsonb) RETURNING id`
    );
    console.log('[GROUPS] created', created.rows[0]);
    const groupId = created.rows[0].id;
    for (const m of rawMembers) {
      await db.execute(
        sql`INSERT INTO group_members (group_id, client_id, role) VALUES (${groupId}::uuid, ${(m as { clientId: string }).clientId}::uuid, ${typeof (m as { role?: unknown }).role === 'string' ? (m as { role: string }).role : null}::varchar)`
      );
    }
    return { group: { id: groupId, members: rawMembers.length } };
  }

  @Post(':id/members')
  async addMember(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'modifier');
    const db = getDb();
    const group = await db.select().from(solidaryGroups).where(eq(solidaryGroups.id, id)).limit(1);
    if (!group[0]) throw new HttpError('Groupe introuvable.', 404, 'not_found');
    const clientId = typeof body.clientId === 'string' ? body.clientId : '';
    if (!clientId) throw new HttpError('clientId est requis.', 400, 'bad_request');
    const mem = await db
      .select({ c: count() })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, id));
    if ((mem[0]?.c ?? 0) >= MAX_MEMBERS)
      throw new HttpError(`Maximum de ${MAX_MEMBERS} membres atteint.`, 400, 'bad_request');
    try {
      const member = await db
        .insert(groupMembers)
        .values({ groupId: id, clientId, role: typeof body.role === 'string' ? body.role : null })
        .returning();
      return { member: member[0] };
    } catch (err: unknown) {
      if (err instanceof Error && 'code' in err && (err as { code: string }).code === 'P2002') {
        throw new HttpError('Ce client est déjà membre du groupe.', 409, 'conflict');
      }
      throw err;
    }
  }

  @Post(':id/close')
  async close(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'modifier');
    const db = getDb();
    const group = await db.select().from(solidaryGroups).where(eq(solidaryGroups.id, id)).limit(1);
    if (!group[0]) throw new HttpError('Groupe introuvable.', 404, 'not_found');
    await db.update(solidaryGroups).set({ status: 'cloture' }).where(eq(solidaryGroups.id, id));
    return { group: { id, status: 'cloture' } };
  }
}
