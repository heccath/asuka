// Controller Comptabilité (SP21, ADR-006) — reproduit routes/accounting.ts
// (US-O-14 → 18, 21, 19/20/22/23 ; SC-BO-24 → 31).
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import {
  adjustProvision,
  closePeriod,
  closeYear,
  computeDepreciation,
  computeProvisions,
  createFixedAsset,
  disposeFixedAsset,
  listFixedAssets,
  listPeriods,
  listProvisions,
  reopenPeriod,
  validateProvisions,
} from './closing.js';
import {
  createBankAccount,
  createManualEntry,
  exportFec,
  financialStatements,
  generalBalance,
  generalLedger,
  getEntry,
  importBankStatement,
  justifyReconciliationItem,
  listBankAccounts,
  listChartAccounts,
  listBankStatements,
  listJournal,
  listReconciliation,
  reconcileStatement,
  reverseEntry,
  validateBankStatement,
  validateManualEntry,
} from './service.js';

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

@Controller('api/v1/accounting')
export class AccountingController {
  // Journal — comptabilite.lire (US-O-14, SC-BO-24).
  @Get('journal')
  async journal(
    @Req() req: Request,
    @Query() q: Record<string, string | undefined>
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return {
      entries: await listJournal({
        journal: str(q.journal),
        from: str(q.from),
        to: str(q.to),
        structureId: str(q.structureId),
      }),
    };
  }

  // Plan comptable — comptabilite.lire.
  @Get('chart')
  async chart(@Req() req: Request): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return { accounts: await listChartAccounts() };
  }

  // Pièce détaillée — comptabilite.lire.
  @Get('entries/:id')
  async entry(@Req() req: Request, @Param('id') entryId: string): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return { entry: await getEntry(entryId) };
  }

  // Saisie manuelle — comptabilite.creer (US-O-16) : brouillon équilibré.
  @Post('entries/manual')
  async manual(
    @Req() req: Request,
    @Body() body: { journal?: unknown; entryDate?: unknown; lines?: unknown }
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'creer');
    if (!Array.isArray(body.lines) || body.lines.length < 2) {
      throw new HttpError('lines (≥ 2) est requis.', 400, 'bad_request');
    }
    const lines = body.lines.map(l => {
      const line = l as { accountCode?: unknown; debit?: unknown; credit?: unknown };
      if (typeof line.accountCode !== 'string' || line.accountCode.length === 0) {
        throw new HttpError('Chaque ligne exige accountCode.', 400, 'bad_request');
      }
      return {
        accountCode: line.accountCode,
        debit: num(line.debit),
        credit: num(line.credit),
      };
    });
    const entry = await createManualEntry({
      journal: str(body.journal),
      entryDate: body.entryDate ? new Date(body.entryDate as string) : new Date(),
      lines,
      createdBy: userId,
    });
    return { entry };
  }

  // Validation d'une écriture manuelle — comptabilite.modifier (US-O-16).
  @HttpCode(200)
  @Post('entries/:id/validate')
  async validateEntry(
    @Req() req: Request,
    @Param('id') entryId: string
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    return { status: await validateManualEntry(entryId, userId) };
  }

  // Contre-passation — comptabilite.modifier (US-O-15, écriture irréversible).
  @Post('entries/:id/reverse')
  async reverse(
    @Req() req: Request,
    @Param('id') entryId: string,
    @Body() body: { reason?: unknown } | undefined
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    return { reversal: await reverseEntry(entryId, userId, str(body?.reason)) };
  }

  // Balance générale — comptabilite.lire (US-O-17, SC-BO-25).
  @Get('balance')
  async balance(
    @Req() req: Request,
    @Query() q: Record<string, string | undefined>
  ): Promise<unknown> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return generalBalance({ from: str(q.from), to: str(q.to), structureId: str(q.structureId) });
  }

  // Grand livre — comptabilite.lire (SC-BO-25).
  @Get('ledger')
  async ledger(
    @Req() req: Request,
    @Query() q: Record<string, string | undefined>
  ): Promise<unknown> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    if (!str(q.code)) {
      throw new HttpError('code du compte requis.', 400, 'bad_request');
    }
    return generalLedger(q.code as string, {
      from: str(q.from),
      to: str(q.to),
      structureId: str(q.structureId),
    });
  }

  // États financiers — comptabilite.lire (US-O-21, SC-BO-29).
  @Get('statements')
  async statements(
    @Req() req: Request,
    @Query() q: Record<string, string | undefined>
  ): Promise<unknown> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return financialStatements({
      from: str(q.from),
      to: str(q.to),
      structureId: str(q.structureId),
    });
  }

  // Export FEC — comptabilite.exporter (US-O-21, accounting.md §8.4). Réponse
  // manuelle (@Res) : headers CSV + corps brut.
  @Get('fec.csv')
  async fec(
    @Req() req: Request,
    @Query() q: Record<string, string | undefined>,
    @Res() res: Response
  ): Promise<void> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'exporter');
    const csv = await exportFec({
      from: str(q.from),
      to: str(q.to),
      structureId: str(q.structureId),
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fec.csv"');
    res.send(csv);
  }

  // Compte bancaire — comptabilite.creer (US-O-18).
  @Post('bank-accounts')
  async createBankAccount(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'creer');
    if (
      !str(body.accountNo) ||
      !str(body.bankName) ||
      !str(body.label) ||
      !str(body.chartAccountCode)
    ) {
      throw new HttpError(
        'accountNo, bankName, label et chartAccountCode sont requis.',
        400,
        'bad_request'
      );
    }
    return {
      account: await createBankAccount({
        accountNo: body.accountNo as string,
        bankName: body.bankName as string,
        label: body.label as string,
        chartAccountCode: body.chartAccountCode as string,
      }),
    };
  }

  @Get('bank-accounts')
  async bankAccounts(@Req() req: Request): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return { accounts: await listBankAccounts() };
  }

  // Import relevé bancaire — comptabilite.creer (US-O-18, SC-BO-27).
  @Post('bank-statements')
  async importStatement(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'creer');
    if (
      !str(body.bankAccountId) ||
      !str(body.periodStart) ||
      !str(body.periodEnd) ||
      num(body.openingBalance) === undefined ||
      num(body.closingBalance) === undefined ||
      typeof body.csv !== 'string'
    ) {
      throw new HttpError(
        'bankAccountId, periodStart, periodEnd, openingBalance, closingBalance et csv sont requis.',
        400,
        'bad_request'
      );
    }
    const result = await importBankStatement({
      bankAccountId: body.bankAccountId as string,
      periodStart: body.periodStart as string,
      periodEnd: body.periodEnd as string,
      openingBalance: num(body.openingBalance) ?? 0,
      closingBalance: num(body.closingBalance) ?? 0,
      fileName: str(body.fileName),
      importedBy: userId,
      csv: body.csv,
    });
    return { statement: result };
  }

  @Get('bank-statements')
  async bankStatements(
    @Req() req: Request,
    @Query() q: Record<string, string | undefined>
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return { statements: await listBankStatements(str(q.bankAccountId)) };
  }

  // Auto-lettrage — comptabilite.modifier (US-O-18).
  @HttpCode(200)
  @Post('bank-statements/:id/reconcile')
  async reconcile(@Req() req: Request, @Param('id') statementId: string): Promise<unknown> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    return reconcileStatement(statementId, userId);
  }

  // Détail rapprochement — comptabilite.lire (SC-BO-27).
  @Get('bank-statements/:id/recon')
  async recon(
    @Req() req: Request,
    @Param('id') statementId: string
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return { items: await listReconciliation(statementId) };
  }

  // Justification d'un écart — comptabilite.modifier (commentaire obligatoire).
  @HttpCode(200)
  @Post('reconciliations/:id/justify')
  async justify(
    @Req() req: Request,
    @Param('id') itemId: string,
    @Body() body: { justification?: unknown }
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    if (typeof body.justification !== 'string') {
      throw new HttpError('justification est requis.', 400, 'bad_request');
    }
    return { status: await justifyReconciliationItem(itemId, body.justification, userId) };
  }

  // Validation du relevé — comptabilite.modifier (US-O-18, tous écarts justifiés).
  @HttpCode(200)
  @Post('bank-statements/:id/validate')
  async validateStatement(
    @Req() req: Request,
    @Param('id') statementId: string
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    return { status: await validateBankStatement(statementId, userId) };
  }

  // =============================================================================
  // Sprint 12–13 — Clôtures, immobilisations, provisions (US-O-19/20/22/23)
  // =============================================================================

  // Périodes — comptabilite.lire (US-O-19/20, SC-BO-28).
  @Get('periods')
  async periods(@Req() req: Request): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return { periods: await listPeriods() };
  }

  // Clôture mensuelle — comptabilite.modifier (US-O-19).
  @HttpCode(200)
  @Post('periods/close')
  async close(
    @Req() req: Request,
    @Body() body: { year?: unknown; month?: unknown }
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    const year = Number(body.year);
    const month = Number(body.month);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new HttpError('year et month (1-12) requis.', 400, 'bad_request');
    }
    return { period: await closePeriod(year, month, userId) };
  }

  // Réouverture contrôlée — comptabilite.modifier (US-O-19, motif obligatoire).
  @HttpCode(200)
  @Post('periods/:id/reopen')
  async reopen(
    @Req() req: Request,
    @Param('id') periodId: string,
    @Body() body: { reason?: unknown }
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    if (typeof body.reason !== 'string') {
      throw new HttpError('reason (motif) est requis.', 400, 'bad_request');
    }
    return { period: await reopenPeriod(periodId, body.reason, userId) };
  }

  // Clôture annuelle + à-nouveaux — comptabilite.modifier (US-O-20).
  @HttpCode(200)
  @Post('year/:year/close')
  async closeYearHandler(
    @Req() req: Request,
    @Param('year') yearParam: string
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    const year = Number(yearParam);
    if (!Number.isInteger(year)) {
      throw new HttpError('year requis.', 400, 'bad_request');
    }
    return { status: await closeYear(year, userId) };
  }

  // Immobilisations — liste (US-O-22, SC-BO-30).
  @Get('assets')
  async assets(@Req() req: Request): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return { assets: await listFixedAssets() };
  }

  // Création d'immobilisation — comptabilite.creer (US-O-22).
  @HttpCode(200)
  @Post('assets')
  async createAsset(
    @Req() req: Request,
    @Body()
    body: {
      name?: unknown;
      acquisitionValue?: unknown;
      acquisitionDate?: unknown;
      depreciationMode?: unknown;
      usefulLifeMonths?: unknown;
      chartAccountCode?: unknown;
      depreciationAccountCode?: unknown;
    }
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'creer');
    if (
      typeof body.name !== 'string' ||
      typeof body.acquisitionValue !== 'number' ||
      typeof body.usefulLifeMonths !== 'number'
    ) {
      throw new HttpError(
        'name, acquisitionValue et usefulLifeMonths (mois) requis.',
        400,
        'bad_request'
      );
    }
    return {
      asset: await createFixedAsset({
        name: body.name,
        acquisitionValue: body.acquisitionValue,
        acquisitionDate:
          typeof body.acquisitionDate === 'string' ? body.acquisitionDate : undefined,
        depreciationMode: body.depreciationMode === 'degressif' ? 'degressif' : 'lineaire',
        usefulLifeMonths: body.usefulLifeMonths,
        chartAccountCode:
          typeof body.chartAccountCode === 'string' ? body.chartAccountCode : undefined,
        depreciationAccountCode:
          typeof body.depreciationAccountCode === 'string'
            ? body.depreciationAccountCode
            : undefined,
      }),
    };
  }

  // Amortissement du mois — comptabilite.modifier (US-O-22).
  @HttpCode(200)
  @Post('assets/depreciate')
  async depreciate(
    @Req() req: Request,
    @Body() body: { period?: unknown }
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    if (typeof body.period !== 'string') {
      throw new HttpError('period (AAAA-MM-01) requis.', 400, 'bad_request');
    }
    return { result: await computeDepreciation(body.period, userId) };
  }

  // Cession d'immobilisation — comptabilite.modifier (US-O-22).
  @HttpCode(200)
  @Post('assets/:id/dispose')
  async dispose(
    @Req() req: Request,
    @Param('id') assetId: string,
    @Body() body: { disposalDate?: unknown; disposalValue?: unknown; soldTo?: unknown }
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    if (typeof body.disposalDate !== 'string' || typeof body.disposalValue !== 'number') {
      throw new HttpError('disposalDate et disposalValue requis.', 400, 'bad_request');
    }
    return {
      asset: await disposeFixedAsset(
        assetId,
        {
          disposalDate: body.disposalDate,
          disposalValue: body.disposalValue,
          soldTo: typeof body.soldTo === 'string' ? body.soldTo : undefined,
        },
        userId
      ),
    };
  }

  // Provisions — liste (US-O-23, SC-BO-31).
  @Get('provisions')
  async provisions(
    @Req() req: Request,
    @Query() q: Record<string, string | undefined>
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'lire');
    return { provisions: await listProvisions(str(q.period)) };
  }

  // Calcul des provisions du mois — comptabilite.modifier (US-O-23).
  @HttpCode(200)
  @Post('provisions/compute')
  async computeProvisionsHandler(
    @Req() req: Request,
    @Body() body: { period?: unknown }
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    if (typeof body.period !== 'string') {
      throw new HttpError('period (AAAA-MM-01) requis.', 400, 'bad_request');
    }
    return { result: await computeProvisions(body.period, userId) };
  }

  // Validation des provisions — comptabilite.modifier (US-O-23).
  @HttpCode(200)
  @Post('provisions/validate')
  async validateProvisionsHandler(
    @Req() req: Request,
    @Body() body: { period?: unknown }
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    if (typeof body.period !== 'string') {
      throw new HttpError('period (AAAA-MM-01) requis.', 400, 'bad_request');
    }
    return { result: await validateProvisions(body.period, userId) };
  }

  // Ajustement justifié d'une provision — comptabilite.modifier (US-O-23).
  @HttpCode(200)
  @Post('provisions/:id/adjust')
  async adjust(
    @Req() req: Request,
    @Param('id') provisionId: string,
    @Body() body: { rate?: unknown; justification?: unknown }
  ): Promise<Record<string, unknown>> {
    const userId = mustAuth(req);
    await gatePermission(userId, 'comptabilite', 'modifier');
    if (typeof body.rate !== 'number' || typeof body.justification !== 'string') {
      throw new HttpError('rate et justification requis.', 400, 'bad_request');
    }
    return {
      provision: await adjustProvision(provisionId, body.rate, body.justification, userId),
    };
  }
}

/** Jeton requis — même contrat que l'ancien helper `mustAuth` de routes/accounting.ts. */
function mustAuth(req: Request): string {
  const auth = req.auth as { sub?: string } | undefined;
  if (!auth?.sub) throw new AuthError('unauthorized', 'Jeton manquant.');
  return auth.sub;
}
