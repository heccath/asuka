// Controller Crédits (SP21, ADR-006) — reproduit routes/credits.ts (US-C-12 → 28).
//  POST /api/v1/credits/simulate (public) · POST .../applications · GET .../applications ·
//  POST .../applications/:id/evaluate|vote|decide|grant · POST /api/v1/credits/guarantees ·
//  POST /api/v1/credits/:id/disburse.
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { getDb } from '../db/context.js';
import { clients, loanApplications, products } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

import {
  createContractAndSchedule,
  decideApplication,
  disburseCredit,
  evaluateApplication,
  listContracts,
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
    return { simulation: await simulateCredit({ productId, amount, duration }) };
  }

  // Dépôt de demande (US-C-13) — credits.creer.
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
    const result = await submitApplication({
      clientId: str(body.clientId) ?? '',
      productId: str(body.productId) ?? '',
      amount: num(body.amount) ?? 0,
      duration: num(body.duration) ?? 0,
      consentVersion: str(body.consentVersion) ?? 'v1',
    });
    return { application: result };
  }

  // File des demandes (SC-BO-09) — credits.lire.
  // Filtre `?status=` appliqué (BUG-3-003) — validé contre l'enum application_status.
  @Get('applications')
  async listApplications(
    @Req() req: Request,
    @Query('status') status?: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'lire');
    type AppStatus = (typeof loanApplications.status.enumValues)[number];
    let statusFilter: AppStatus | undefined;
    if (status !== undefined && status !== '') {
      if (!(loanApplications.status.enumValues as readonly string[]).includes(status)) {
        throw new HttpError(
          `Statut inconnu : ${status}. Valeurs acceptées : ${loanApplications.status.enumValues.join(', ')}.`,
          400,
          'bad_request'
        );
      }
      statusFilter = status as AppStatus;
    }
    const db = getDb();
    const rows = await db
      .select({
        id: loanApplications.id,
        status: loanApplications.status,
        amount: loanApplications.amountRequested,
        duration: loanApplications.duration,
        submittedAt: loanApplications.submittedAt,
        clientName: sql`${clients.firstName} || ' ' || ${clients.lastName}`,
        productName: products.name,
      })
      .from(loanApplications)
      .leftJoin(clients, eq(clients.id, loanApplications.clientId))
      .leftJoin(products, eq(products.id, loanApplications.productId))
      .where(statusFilter ? eq(loanApplications.status, statusFilter) : undefined)
      .orderBy(desc(loanApplications.submittedAt));
    return { applications: rows };
  }

  // Contrats + agrégats portefeuille (SC-BO-10/13) — credits.lire.
  @Get('contracts')
  async contracts(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'lire');
    return await listContracts();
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
    const result = await decideApplication({
      applicationId,
      decidedBy: req.auth.sub,
      approvedBy: str(body.approvedBy) ?? '',
      otpCode: str(body.otpCode) ?? '',
      decision: str(body.decision) as 'approuvee' | 'refusee' | 'complements',
    });
    return { application: result };
  }

  // Enregistrement d'une garantie (US-C-18) — credits.octroyer.
  @Post('guarantees')
  async guarantee(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'octroyer');
    if (
      !str(body.contractId) ||
      (body.type !== 'caution' &&
        body.type !== 'nantissement' &&
        body.type !== 'hypotheque' &&
        body.type !== 'epargne_garantie') ||
      num(body.valuation) === undefined
    ) {
      throw new HttpError(
        'contractId, type (caution|nantissement|hypotheque|epargne_garantie) et valuation sont requis.',
        400,
        'bad_request'
      );
    }
    const result = await registerGuarantee({
      applicationId: '',
      contractId: str(body.contractId) ?? '',
      type: str(body.type) as 'caution' | 'nantissement' | 'hypotheque' | 'epargne_garantie',
      description: str(body.description),
      valuation: num(body.valuation) ?? 0,
    });
    return { guarantee: result };
  }

  // Octroi : contrat + échéancier (US-C-25) — credits.octroyer.
  @Post('applications/:id/grant')
  async grant(
    @Req() req: Request,
    @Param('id') applicationId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'octroyer');
    if (!str(body.structureId)) {
      throw new HttpError('structureId est requis.', 400, 'bad_request');
    }
    const contractNo = str(body.contractNo) ?? `CT-${Date.now()}`;
    const result = await createContractAndSchedule({
      applicationId,
      structureId: body.structureId as string,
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
