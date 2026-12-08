// Controller Crédits (SP21, ADR-006) — reproduit routes/credits.ts (US-C-12 → 28),
// complété par le circuit D1 :
//  POST /api/v1/credits/simulate (public) · POST .../applications (?draft) ·
//  GET .../applications · GET|PATCH .../applications/:id ·
//  POST .../applications/:id/submit|cancel|complements|evaluate|vote|decide|grant ·
//  POST /api/v1/credits/guarantees · GET .../contracts · GET .../contracts/:id[/guarantees] ·
//  POST /api/v1/credits/:id/disburse.
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission, requirePermission } from '../common/auth/permissions.js';
import { parseCalendarRange } from '../common/date-range.js';
import { loanApplications } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

import {
  type ComplementPiece,
  assertUuid,
  cancelApplication,
  getApplicationDetail,
  getContractDetail,
  listApplications,
  listContractGuarantees,
  respondToComplements,
  submitDraft,
  updateDraft,
} from './applications.js';
import {
  createContractAndSchedule,
  decideApplication,
  disburseCredit,
  evaluateApplication,
  listContracts,
  listCreditCalendar,
  registerGuarantee,
  simulateCredit,
  submitApplication,
  voteInCommittee,
} from './service.js';

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function pieces(v: unknown): ComplementPiece[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, 20)
    .map((p): ComplementPiece | null => {
      if (typeof p === 'string' && p.trim()) return { name: p.trim().slice(0, 160) };
      if (p && typeof p === 'object') {
        const o = p as Record<string, unknown>;
        const name = str(o.name);
        if (name) return { name: name.slice(0, 160), ref: str(o.ref)?.slice(0, 255) };
      }
      return null;
    })
    .filter((p): p is ComplementPiece => p !== null);
}

@Controller('api/v1/credits')
export class CreditsController {
  // Simulation — publique comme la simu d'un prospect non connecté (US-C-12).
  @HttpCode(200)
  @Post('simulate')
  async simulate(@Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const productId = str(body.productId);
    const amount = num(body.amount);
    const duration = num(body.duration);
    if (!productId || !amount || !duration) {
      throw new HttpError('productId, amount et duration sont requis.', 400, 'bad_request');
    }
    assertUuid(productId, 'Produit');
    return { simulation: await simulateCredit({ productId, amount, duration }) };
  }

  // Dépôt de demande (US-C-13) — credits.creer. `draft: true` enregistre un brouillon ;
  // `groupId` est obligatoire pour un produit de crédit de groupe.
  @Post('applications')
  async submit(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'creer');
    if (!str(body.clientId) || !str(body.productId) || !num(body.amount) || !num(body.duration)) {
      throw new HttpError(
        'clientId, productId, amount et duration sont requis.',
        400,
        'bad_request'
      );
    }
    assertUuid(str(body.clientId) ?? '', 'Client');
    assertUuid(str(body.productId) ?? '', 'Produit');
    const groupId = str(body.groupId);
    if (groupId) assertUuid(groupId, 'Groupe');
    const result = await submitApplication({
      clientId: str(body.clientId) ?? '',
      productId: str(body.productId) ?? '',
      amount: num(body.amount) ?? 0,
      duration: num(body.duration) ?? 0,
      consentVersion: str(body.consentVersion) ?? 'v1',
      groupId,
      draft: body.draft === true,
    });
    return { application: result };
  }

  // File des demandes (SC-BO-09) — credits.lire.
  // Filtre `?status=` appliqué (BUG-3-003) — validé contre l'enum application_status.
  @Get('applications')
  async listApplicationsRoute(
    @Req() req: Request,
    @Query('status') status?: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'lire');
    if (status !== undefined && status !== '') {
      if (!(loanApplications.status.enumValues as readonly string[]).includes(status)) {
        throw new HttpError(
          `Statut inconnu : ${status}. Valeurs acceptées : ${loanApplications.status.enumValues.join(', ')}.`,
          400,
          'bad_request'
        );
      }
    }
    return { applications: await listApplications(status || undefined) };
  }

  // Détail d'une demande : étapes, évaluation, votes, décision, garanties — credits.lire.
  @Get('applications/:id')
  async getApplication(
    @Req() req: Request,
    @Param('id') id: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'lire');
    return await getApplicationDetail(id);
  }

  // Modification d'un brouillon — credits.creer.
  @Patch('applications/:id')
  async patchApplication(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'creer');
    const productId = str(body.productId);
    if (productId) assertUuid(productId, 'Produit');
    let groupId: string | null | undefined;
    if (body.groupId === null) groupId = null;
    else if (str(body.groupId)) {
      groupId = str(body.groupId);
      assertUuid(groupId ?? '', 'Groupe');
    }
    return {
      application: await updateDraft(id, {
        productId,
        amount: num(body.amount),
        duration: num(body.duration),
        groupId,
      }),
    };
  }

  // Soumission d'un brouillon (brouillon → soumise) — credits.creer.
  @HttpCode(200)
  @Post('applications/:id/submit')
  async submitDraftRoute(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'creer');
    return { application: await submitDraft(id, str(body.consentVersion) ?? 'v1') };
  }

  // Annulation motivée (→ annulee) — credits.creer.
  @HttpCode(200)
  @Post('applications/:id/cancel')
  async cancel(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'creer');
    return { application: await cancelApplication(id, str(body.reason) ?? '') };
  }

  // Réponse aux compléments demandés (complements → en_evaluation) — credits.creer.
  @HttpCode(200)
  @Post('applications/:id/complements')
  async complements(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'creer');
    return {
      application: await respondToComplements(id, {
        comment: str(body.comment),
        pieces: pieces(body.pieces),
      }),
    };
  }

  // Calendrier des échéances de tous les contrats sur une période — credits.lire.
  @Get('calendar')
  async calendar(
    @Req() req: Request,
    @Query('from') from?: string,
    @Query('to') to?: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'lire');
    const range = parseCalendarRange(from, to);
    return { range, installments: await listCreditCalendar(range) };
  }

  // Contrats + agrégats portefeuille (SC-BO-10/13) — credits.lire.
  // Phase 9 (fin-F3) : limit/offset optionnels, plafonnés côté service.
  @Get('contracts')
  async contracts(
    @Req() req: Request,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'lire');
    return await listContracts({
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  // Détail d'un contrat + tableau d'amortissement complet — credits.lire.
  @Get('contracts/:id')
  async contractDetail(
    @Req() req: Request,
    @Param('id') id: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'lire');
    return await getContractDetail(id);
  }

  // Garanties d'un contrat — credits.lire.
  @Get('contracts/:id/guarantees')
  async contractGuarantees(
    @Req() req: Request,
    @Param('id') id: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'lire');
    return { guarantees: await listContractGuarantees(id) };
  }

  // Évaluation (US-C-18/19) — credits.evaluer.
  @HttpCode(200)
  @Post('applications/:id/evaluate')
  async evaluate(
    @Req() req: Request,
    @Param('id') applicationId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'evaluer');
    assertUuid(applicationId, 'Demande');
    if (num(body.monthlyIncome) === undefined || num(body.monthlyExpenses) === undefined) {
      throw new HttpError('monthlyIncome et monthlyExpenses sont requis.', 400, 'bad_request');
    }
    const recommendation = str(body.recommendation);
    const result = await evaluateApplication({
      applicationId,
      monthlyIncome: num(body.monthlyIncome) ?? 0,
      monthlyExpenses: num(body.monthlyExpenses) ?? 0,
      fiveC:
        body.fiveC && typeof body.fiveC === 'object' ? (body.fiveC as Record<string, unknown>) : {},
      recommendation:
        recommendation === 'favorable' || recommendation === 'defavorable'
          ? recommendation
          : 'reserve',
      justification: str(body.justification),
    });
    return { evaluation: result };
  }

  // Vote comité (US-C-21) — credits.decider.
  @Post('applications/:id/vote')
  async vote(
    @Req() req: Request,
    @Param('id') applicationId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'decider');
    assertUuid(applicationId, 'Demande');
    if (body.vote !== 'pour' && body.vote !== 'contre' && body.vote !== 'abstention') {
      throw new HttpError('vote invalide (pour | contre | abstention).', 400, 'bad_request');
    }
    const vote = str(body.vote) as 'pour' | 'contre' | 'abstention';
    const result = await voteInCommittee(applicationId, req.auth.sub, vote, str(body.comment));
    return { vote: result };
  }

  // Décision finale — double validation + OTP (US-C-20) — credits.decider.
  @HttpCode(200)
  @Post('applications/:id/decide')
  async decide(
    @Req() req: Request,
    @Param('id') applicationId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'decider');
    assertUuid(applicationId, 'Demande');
    if (
      !str(body.approvedBy) ||
      !str(body.otpCode) ||
      (body.decision !== 'approuvee' &&
        body.decision !== 'refusee' &&
        body.decision !== 'complements')
    ) {
      throw new HttpError(
        'approvedBy, otpCode et decision (approuvee|refusee|complements) sont requis.',
        400,
        'bad_request'
      );
    }
    assertUuid(str(body.approvedBy) ?? '', 'Utilisateur approbateur');
    const result = await decideApplication({
      applicationId,
      decidedBy: req.auth.sub,
      approvedBy: str(body.approvedBy) ?? '',
      otpCode: str(body.otpCode) ?? '',
      decision: str(body.decision) as 'approuvee' | 'refusee' | 'complements',
      comment: str(body.comment),
    });
    return { application: result };
  }

  // Enregistrement d'une garantie (US-C-18) — credits.octroyer (ou credits.evaluer
  // au stade de la demande, avant l'existence du contrat).
  @Post('guarantees')
  async guarantee(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const contractId = str(body.contractId);
    const applicationId = str(body.applicationId);
    if (contractId || !applicationId) {
      await gatePermission(req.auth.sub, 'credits', 'octroyer');
    } else if (
      !(await requirePermission(req.auth.sub, 'credits', 'octroyer')) &&
      !(await requirePermission(req.auth.sub, 'credits', 'evaluer'))
    ) {
      throw new HttpError(
        'Permission credits.octroyer ou credits.evaluer requise.',
        403,
        'forbidden'
      );
    }
    if (
      (!contractId && !applicationId) ||
      (body.type !== 'caution' &&
        body.type !== 'nantissement' &&
        body.type !== 'hypotheque' &&
        body.type !== 'epargne_garantie') ||
      num(body.valuation) === undefined
    ) {
      throw new HttpError(
        'contractId (ou applicationId), type (caution|nantissement|hypotheque|epargne_garantie) et valuation sont requis.',
        400,
        'bad_request'
      );
    }
    if (contractId) assertUuid(contractId, 'Contrat');
    if (applicationId) assertUuid(applicationId, 'Demande');
    const result = await registerGuarantee({
      applicationId: applicationId ?? '',
      contractId,
      type: str(body.type) as 'caution' | 'nantissement' | 'hypotheque' | 'epargne_garantie',
      description: str(body.description),
      valuation: num(body.valuation) ?? 0,
    });
    return { guarantee: result };
  }

  // Octroi : contrat + échéancier (US-C-25) — credits.octroyer.
  // `structureId` facultatif : par défaut, l'agence du client.
  @Post('applications/:id/grant')
  async grant(
    @Req() req: Request,
    @Param('id') applicationId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'octroyer');
    assertUuid(applicationId, 'Demande');
    const structureId = str(body.structureId);
    if (structureId) assertUuid(structureId, 'Structure');
    const contractNo = str(body.contractNo) ?? `CT-${Date.now()}`;
    const result = await createContractAndSchedule({
      applicationId,
      structureId,
      contractNo,
      generatedBy: req.auth.sub,
    });
    return { contract: result };
  }

  // Décaissement (US-C-26 → 28) — credits.octroyer.
  @Post(':id/disburse')
  async disburse(
    @Req() req: Request,
    @Param('id') contractId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'octroyer');
    assertUuid(contractId, 'Contrat');
    if ((body.channel !== 'guichet' && body.channel !== 'mobile_money') || !str(body.otpCode)) {
      throw new HttpError(
        'channel (guichet|mobile_money) et otpCode sont requis.',
        400,
        'bad_request'
      );
    }
    const result = await disburseCredit({
      contractId,
      channel: body.channel === 'mobile_money' ? 'mobile_money' : 'guichet',
      registerId: str(body.registerId),
      otpCode: str(body.otpCode) ?? '',
      requestedBy: req.auth.sub,
    });
    return { disbursement: result };
  }
}
