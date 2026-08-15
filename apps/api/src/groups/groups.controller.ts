// Controller groupes solidaires (E2 — point-systeme-complet.md) : constitution
// du groupe (3-20 membres, rôles), suivi (membres, cycles) et clôture.
// Gates : groupes.lire / groupes.creer / groupes.modifier.
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { getDb } from '../db/context.js';
import {
  clients,
  groupCycles,
  groupMembers,
  products,
  solidaryGroups,
} from '../db/schema.js';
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
  // Liste des groupes de l'opérateur (RLS tenant) + compteur de membres.
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const db = getDb();
    const rows = await db.select().from(solidaryGroups).orderBy(solidaryGroups.createdAt);
    const result = [];
    for (const g of rows) {
      const [members] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(groupMembers)
        .where(eq(groupMembers.groupId, g.id));
      result.push({ ...g, members: members?.n ?? 0 });
    }
    return { groups: result };
  }

  // Détail : groupe + membres (nom du client) + cycles.
  @Get(':id')
  async detail(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const db = getDb();
    const [group] = await db.select().from(solidaryGroups).where(eq(solidaryGroups.id, id));
    if (!group) throw new HttpError('Groupe introuvable.', 404, 'not_found');
    const members = await db
      .select({
        id: groupMembers.id,
        clientId: groupMembers.clientId,
        role: groupMembers.role,
        joinedAt: groupMembers.joinedAt,
        status: groupMembers.status,
        lastName: clients.lastName,
        firstName: clients.firstName,
        phone: clients.phone,
      })
      .from(groupMembers)
      .innerJoin(clients, eq(clients.id, groupMembers.clientId))
      .where(eq(groupMembers.groupId, id))
      .orderBy(groupMembers.joinedAt);
    const cycles = await db
      .select()
      .from(groupCycles)
      .where(eq(groupCycles.groupId, id))
      .orderBy(groupCycles.cycleNo);
    return { group: { ...group, members: members.length, memberRows: members, cycles } };
  }

  // Constitution : nom + produit credit_groupe + 3 à 20 membres distincts.
  @Post()
  async create(@Req() req: Request, @Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
    await gate(req, 'creer');
    const db = getDb();
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const productId = typeof body.productId === 'string' ? body.productId : '';
    const rawMembers = Array.isArray(body.members) ? body.members : [];
    if (!name) throw new HttpError('name est requis.', 400, 'bad_request');
    if (!productId) throw new HttpError('productId est requis.', 400, 'bad_request');
    if (rawMembers.length < MIN_MEMBERS || rawMembers.length > MAX_MEMBERS) {
      throw new HttpError(`Un groupe solidaire compte ${MIN_MEMBERS} à ${MAX_MEMBERS} membres.`, 400, 'bad_request');
    }
    const memberIds = rawMembers.map(m =>
      typeof (m as { clientId?: unknown }).clientId === 'string' ? (m as { clientId: string }).clientId : ''
    );
    if (memberIds.some(m => !m) || new Set(memberIds).size !== memberIds.length) {
      throw new HttpError('Membres invalides ou en double.', 400, 'bad_request');
    }

    // Le produit doit être de type credit_groupe (sinon pas de caution solidaire).
    const [product] = await db.select().from(products).where(eq(products.id, productId));
    if (!product) throw new HttpError('Produit introuvable.', 404, 'not_found');
    if (product.type !== 'credit_groupe') {
      throw new HttpError('Le produit doit être de type credit_groupe.', 400, 'bad_request');
    }
    // Tous les membres doivent être des clients visibles (le RLS filtre déjà —
    // un select sans résultat = membre hors tenant → 400).
    const visible = await db
      .select({ id: clients.id })
      .from(clients)
      .where(inArray(clients.id, memberIds));
    if (visible.length !== memberIds.length) {
      throw new HttpError('Un membre est introuvable ou hors périmètre.', 400, 'bad_request');
    }

    const tenantId = (
      await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
    ).rows[0]?.id;
    if (!tenantId) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');

    const rules = {
      taille_min: MIN_MEMBERS,
      taille_max: MAX_MEMBERS,
      caution_solidaire: true,
    };
    const [created] = await db
      .insert(solidaryGroups)
      .values({ tenantId, name, productId, rules })
      .returning();
    await db.insert(groupMembers).values(
      rawMembers.map(m => ({
        groupId: created.id,
        clientId: (m as { clientId: string }).clientId,
        role: typeof (m as { role?: unknown }).role === 'string' ? (m as { role: string }).role : null,
      }))
    );
    return { group: { ...created, members: rawMembers.length } };
  }

  // Ajout d'un membre (max 20, pas de doublon).
  @Post(':id/members')
  async addMember(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'modifier');
    const db = getDb();
    const [group] = await db.select().from(solidaryGroups).where(eq(solidaryGroups.id, id));
    if (!group) throw new HttpError('Groupe introuvable.', 404, 'not_found');
    const clientId = typeof body.clientId === 'string' ? body.clientId : '';
    if (!clientId) throw new HttpError('clientId est requis.', 400, 'bad_request');
    const existing = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(groupMembers)
      .where(eq(groupMembers.groupId, id));
    if ((existing[0]?.n ?? 0) >= MAX_MEMBERS) {
      throw new HttpError(`Maximum de ${MAX_MEMBERS} membres atteint.`, 400, 'bad_request');
    }
    const [member] = await db
      .insert(groupMembers)
      .values({
        groupId: id,
        clientId,
        role: typeof body.role === 'string' ? body.role : null,
      })
      .onConflictDoNothing({ target: [groupMembers.groupId, groupMembers.clientId] })
      .returning();
    if (!member) throw new HttpError('Ce client est déjà membre du groupe.', 409, 'conflict');
    return { member };
  }

  // Clôture du groupe (départ de tous les membres actifs).
  @Post(':id/close')
  async close(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'modifier');
    const db = getDb();
    const [group] = await db.select().from(solidaryGroups).where(eq(solidaryGroups.id, id));
    if (!group) throw new HttpError('Groupe introuvable.', 404, 'not_found');
    await db.update(solidaryGroups).set({ status: 'cloture' }).where(eq(solidaryGroups.id, id));
    return { group: { id, status: 'cloture' } };
  }
}
