// Controller groupes solidaires (E2 — point-systeme-complet.md) : constitution
// du groupe (3-20 membres, rôles), suivi (membres, cycles) et clôture.
// Gates : groupes.lire / groupes.creer / groupes.modifier.
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { getPrisma, getTenantId } from '../db/context.js';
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
    const prisma = getPrisma();
    const tenantId = await getTenantId();
    const rows = await prisma.solidaryGroup.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
    });
    const result = [];
    for (const g of rows) {
      const memberCount = await prisma.groupMember.count({ where: { groupId: g.id } });
      result.push({ ...g, members: memberCount });
    }
    return { groups: result };
  }

  // Détail : groupe + membres (nom du client) + cycles.
  @Get(':id')
  async detail(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const prisma = getPrisma();
    const group = await prisma.solidaryGroup.findUnique({ where: { id } });
    if (!group) throw new HttpError('Groupe introuvable.', 404, 'not_found');
    const members = await prisma.groupMember.findMany({
      where: { groupId: id },
      include: {
        client: {
          select: { lastName: true, firstName: true, phone: true },
        },
      },
      orderBy: { joinedAt: 'asc' },
    });
    const cycles = await prisma.groupCycle.findMany({
      where: { groupId: id },
      orderBy: { cycleNo: 'asc' },
    });
    return {
      group: {
        ...group,
        members: members.length,
        memberRows: members.map(m => ({
          id: m.id,
          clientId: m.clientId,
          role: m.role,
          joinedAt: m.joinedAt,
          status: m.status,
          lastName: m.client?.lastName ?? null,
          firstName: m.client?.firstName ?? null,
          phone: m.client?.phone ?? null,
        })),
        cycles,
      },
    };
  }

  // Constitution : nom + produit credit_groupe + 3 à 20 membres distincts.
  @Post()
  async create(@Req() req: Request, @Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
    await gate(req, 'creer');
    const prisma = getPrisma();
    const tenantId = await getTenantId();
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

    // Le produit doit être de type credit_groupe.
    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw new HttpError('Produit introuvable.', 404, 'not_found');
    if (product.type !== 'credit_groupe') {
      throw new HttpError('Le produit doit être de type credit_groupe.', 400, 'bad_request');
    }
    // Tous les membres doivent être des clients visibles.
    const visible = await prisma.client.findMany({
      where: { id: { in: memberIds } },
      select: { id: true },
    });
    if (visible.length !== memberIds.length) {
      throw new HttpError('Un membre est introuvable ou hors périmètre.', 400, 'bad_request');
    }

    const rules = {
      taille_min: MIN_MEMBERS,
      taille_max: MAX_MEMBERS,
      caution_solidaire: true,
    };
    const created = await prisma.solidaryGroup.create({
      data: { tenantId, name, productId, rules },
    });
    await prisma.groupMember.createMany({
      data: rawMembers.map(m => ({
        groupId: created.id,
        clientId: (m as { clientId: string }).clientId,
        role: typeof (m as { role?: unknown }).role === 'string' ? (m as { role: string }).role : null,
      })),
    });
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
    const prisma = getPrisma();
    const group = await prisma.solidaryGroup.findUnique({ where: { id } });
    if (!group) throw new HttpError('Groupe introuvable.', 404, 'not_found');
    const clientId = typeof body.clientId === 'string' ? body.clientId : '';
    if (!clientId) throw new HttpError('clientId est requis.', 400, 'bad_request');
    const memberCount = await prisma.groupMember.count({ where: { groupId: id } });
    if (memberCount >= MAX_MEMBERS) {
      throw new HttpError(`Maximum de ${MAX_MEMBERS} membres atteint.`, 400, 'bad_request');
    }
    try {
      const member = await prisma.groupMember.create({
        data: {
          groupId: id,
          clientId,
          role: typeof body.role === 'string' ? body.role : null,
        },
      });
      return { member };
    } catch (err: unknown) {
      if (err instanceof Error && 'code' in err && (err as { code: string }).code === 'P2002') {
        throw new HttpError('Ce client est déjà membre du groupe.', 409, 'conflict');
      }
      throw err;
    }
  }

  // Clôture du groupe (départ de tous les membres actifs).
  @Post(':id/close')
  async close(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'modifier');
    const prisma = getPrisma();
    const group = await prisma.solidaryGroup.findUnique({ where: { id } });
    if (!group) throw new HttpError('Groupe introuvable.', 404, 'not_found');
    await prisma.solidaryGroup.update({
      where: { id },
      data: { status: 'cloture' },
    });
    return { group: { id, status: 'cloture' } };
  }
}
