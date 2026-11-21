// Controller Contentieux & Radiation (SP21, ADR-006) — reproduit
// routes/litigation.ts (US-O-26 → 32, US-C-39 → 45).
import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import {
  addLitigationCost,
  addLitigationEvent,
  approveRescheduling,
  approveWriteOff,
  closeClientRelation,
  closeContract,
  collectionKpis,
  getClientHistory,
  getLitigationCase,
  listLitigationCases,
  listReschedulings,
  listWriteOffApprovers,
  listWriteOffs,
  openLitigationCase,
  proposeWriteOff,
  realizeGuarantee,
  recordPostWriteoffRecovery,
  rejectWriteOff,
  requestRescheduling,
  requestWriteOffOtp,
} from './litigation.js';

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

@Controller('api/v1/collections')
export class LitigationController {
  // --- Contentieux -----------------------------------------------------------

  // Ouvrir un dossier (US-O-26) — recouvrement.executer.
  @Post('litigation')
  async openCase(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!str(body.contractId)) {
      throw new HttpError('contractId est requis.', 400, 'bad_request');
    }
    const result = await openLitigationCase(
      body.contractId as string,
      req.auth.sub,
      num(body.openingCost) ?? 0
    );
    return { case: result };
  }

  // Liste des dossiers (US-O-29) — recouvrement.lire.
  @Get('litigation')
  async listCases(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'lire');
    return { cases: await listLitigationCases() };
  }

  // Détail d'un dossier — recouvrement.lire.
  @Get('litigation/:id')
  async getCase(
    @Req() req: Request,
    @Param('id') caseId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'lire');
    return { case: await getLitigationCase(caseId) };
  }

  // Événement de chronologie (US-O-29) — recouvrement.executer.
  @Post('litigation/:id/events')
  async addEvent(
    @Req() req: Request,
    @Param('id') caseId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!str(body.eventType)) {
      throw new HttpError('eventType est requis.', 400, 'bad_request');
    }
    const result = await addLitigationEvent(
      caseId,
      {
        eventType: body.eventType as string,
        description: str(body.description),
        amount: num(body.amount),
      },
      req.auth.sub
    );
    return { event: result };
  }

  // Frais contentieux (US-O-29) — recouvrement.executer.
  @Post('litigation/:id/costs')
  async addCost(
    @Req() req: Request,
    @Param('id') caseId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!str(body.costType) || num(body.amount) == null) {
      throw new HttpError('costType et amount sont requis.', 400, 'bad_request');
    }
    const result = await addLitigationCost(
      caseId,
      {
        costType: body.costType as string,
        amount: body.amount as number,
        imputation: body.imputation === 'imf' ? 'imf' : 'client',
      },
      req.auth.sub
    );
    return { cost: result };
  }

  // --- Rééchelonnement --------------------------------------------------------

  // Demander un rééchelonnement (US-O-27) — recouvrement.executer.
  @Post('reschedulings')
  async reschedule(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!str(body.contractId) || num(body.downPayment) == null) {
      throw new HttpError('contractId et downPayment sont requis.', 400, 'bad_request');
    }
    const result = await requestRescheduling(body.contractId as string, {
      downPayment: body.downPayment as number,
      requestedBy: req.auth.sub,
    });
    return { rescheduling: result };
  }

  // Liste des demandes de rééchelonnement — recouvrement.lire.
  @Get('reschedulings')
  async listReschedulings(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'lire');
    return { reschedulings: await listReschedulings() };
  }

  // Approuver un rééchelonnement (US-O-27) — recouvrement.executer.
  @HttpCode(200)
  @Post('reschedulings/:id/approve')
  async approveReschedule(
    @Req() req: Request,
    @Param('id') reschedulingId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    return { rescheduling: await approveRescheduling(reschedulingId, req.auth.sub) };
  }

  // --- Garanties --------------------------------------------------------------

  // Réaliser une garantie (US-O-30) — recouvrement.executer.
  @HttpCode(200)
  @Post('guarantees/:id/realize')
  async realize(
    @Req() req: Request,
    @Param('id') guaranteeId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (num(body.disposalValue) == null) {
      throw new HttpError('disposalValue est requis.', 400, 'bad_request');
    }
    const result = await realizeGuarantee(guaranteeId, {
      disposalValue: body.disposalValue as number,
      soldTo: str(body.soldTo),
      realizedBy: req.auth.sub,
    });
    return { guarantee: result };
  }

  // --- Radiation --------------------------------------------------------------

  // Proposer une radiation (US-O-31) — recouvrement.executer.
  @Post('writeoffs')
  async propose(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!str(body.contractId) || num(body.amount) == null || !str(body.reason)) {
      throw new HttpError('contractId, amount et reason sont requis.', 400, 'bad_request');
    }
    const result = await proposeWriteOff(body.contractId as string, {
      amount: body.amount as number,
      reason: body.reason as string,
      proposedBy: req.auth.sub,
    });
    return { writeoff: result };
  }

  // Double validation + OTP (US-O-31) — recouvrement.executer.
  @HttpCode(200)
  @Post('writeoffs/:id/approve')
  async approveWrite(
    @Req() req: Request,
    @Param('id') writeoffId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!str(body.secondApprover) || !str(body.otpCode)) {
      throw new HttpError('secondApprover et otpCode sont requis.', 400, 'bad_request');
    }
    const result = await approveWriteOff(writeoffId, {
      approvedBy: req.auth.sub,
      secondApprover: body.secondApprover as string,
      otpCode: body.otpCode as string,
    });
    return { writeoff: result };
  }

  // Approbateurs possibles pour la seconde validation — recouvrement.executer.
  @Get('writeoffs/approvers')
  async approvers(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    return { approvers: await listWriteOffApprovers(req.auth.sub) };
  }

  // Envoie l'OTP au second approbateur — recouvrement.executer.
  @HttpCode(200)
  @Post('writeoffs/:id/otp')
  async sendOtp(
    @Req() req: Request,
    @Param('id') writeoffId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!str(body.secondApprover)) {
      throw new HttpError('secondApprover est requis.', 400, 'bad_request');
    }
    return await requestWriteOffOtp(writeoffId, body.secondApprover as string, req.auth.sub);
  }

  // Rejeter une proposition (US-O-31) — recouvrement.executer.
  @HttpCode(200)
  @Post('writeoffs/:id/reject')
  async reject(
    @Req() req: Request,
    @Param('id') writeoffId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!str(body.reason)) {
      throw new HttpError('reason est requis.', 400, 'bad_request');
    }
    return { writeoff: await rejectWriteOff(writeoffId, req.auth.sub, body.reason as string) };
  }

  // Encaissement post-radiation (US-O-32) — recouvrement.executer.
  @HttpCode(200)
  @Post('writeoffs/:id/recover')
  async recover(
    @Req() req: Request,
    @Param('id') writeoffId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (num(body.amount) == null) {
      throw new HttpError('amount est requis.', 400, 'bad_request');
    }
    const result = await recordPostWriteoffRecovery(writeoffId, {
      amount: body.amount as number,
      receivedBy: req.auth.sub,
    });
    return { writeoff: result };
  }

  // Liste des radiations — recouvrement.lire.
  @Get('writeoffs')
  async listWriteoffs(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'lire');
    return { writeoffs: await listWriteOffs() };
  }

  // --- Fin de cycle (SP15-T1, US-C-43 → 45) ------------------------------------

  // Clôture du contrat + libération des garanties — recouvrement.executer.
  @HttpCode(200)
  @Post('contracts/:id/close')
  async closeContract(
    @Req() req: Request,
    @Param('id') contractId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    return { contract: await closeContract(contractId, req.auth.sub) };
  }

  // Clôture de la relation (purge KYC 5 ans, US-C-45) — recouvrement.executer.
  @HttpCode(200)
  @Post('clients/:id/close')
  async closeClient(
    @Req() req: Request,
    @Param('id') clientId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    return { client: await closeClientRelation(clientId, req.auth.sub) };
  }

  // Historique client (US-C-44) — recouvrement.lire.
  @Get('clients/:id/history')
  async clientHistory(
    @Req() req: Request,
    @Param('id') clientId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'lire');
    return { history: await getClientHistory(clientId) };
  }

  // --- KPIs recouvrement (US-O-33) ----------------------------------------------

  @Get('kpis')
  async kpis(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'lire');
    return { kpis: await collectionKpis() };
  }
}
