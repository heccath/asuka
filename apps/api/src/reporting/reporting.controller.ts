// Controller Reporting (SP21, ADR-006) — reproduit routes/reporting.ts
// (US-O-33 → 36, US-P-12, reporting.md §3-8).
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import { monthlySeries } from './series.js';
import {
  consolidatedReport,
  createReportDefinition,
  dashboardKpis,
  deleteReportDefinition,
  getRunSnapshot,
  listReportDefinitions,
  listReportRuns,
  regulatoryReport,
  reportToCsv,
  runReport,
  socialReport,
} from './service.js';

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

@Controller('api/v1/reporting')
export class ReportingController {
  // KPIs portefeuille (US-O-33) — reporting.lire.
  @Get('kpis')
  async kpis(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'lire');
    return { kpis: await dashboardKpis() };
  }

  // Séries mensuelles du tableau de bord (12 mois) — reporting.lire.
  @Get('series')
  async series(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'lire');
    return { series: await monthlySeries() };
  }

  // Rapport consolidé siège (reporting.md §9-5) — reporting.lire.
  @Get('consolidated')
  async consolidated(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'lire');
    return { report: await consolidatedReport() };
  }

  // Rapport réglementaire LCB-FT (US-O-35) — reporting.lire.
  @Get('regulatory')
  async regulatory(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'lire');
    return { report: await regulatoryReport() };
  }

  // Rapport social (reporting.md §4) — reporting.lire.
  @Get('social')
  async social(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'lire');
    return { report: await socialReport() };
  }

  // --- Rapports programmés (reporting.md §6) -----------------------------------

  // Liste des définitions — reporting.lire.
  @Get('definitions')
  async definitions(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'lire');
    return { definitions: await listReportDefinitions() };
  }

  // Créer une définition — reporting.configurer.
  @Post('definitions')
  async createDefinition(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'configurer');
    const name = str(body.name);
    const type = body.type;
    if (!name || !['kpi', 'consolide', 'reglementaire', 'social'].includes(type as string)) {
      throw new HttpError(
        'name et type (kpi|consolide|reglementaire|social) sont requis.',
        400,
        'bad_request'
      );
    }
    const result = await createReportDefinition({
      name,
      type: type as 'kpi' | 'consolide' | 'reglementaire' | 'social',
      config:
        typeof body.config === 'object' && body.config
          ? (body.config as Record<string, unknown>)
          : undefined,
      recipients: Array.isArray(body.recipients) ? (body.recipients as string[]) : undefined,
      periodicity: str(body.periodicity),
      format: str(body.format),
    });
    return { definition: result };
  }

  // Supprimer une définition — reporting.configurer.
  @Delete('definitions/:id')
  async deleteDefinition(@Req() req: Request, @Param('id') definitionId: string): Promise<unknown> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'configurer');
    return deleteReportDefinition(definitionId);
  }

  // Exécuter une définition + archiver le run — reporting.exporter.
  @HttpCode(200)
  @Post('definitions/:id/run')
  async run(
    @Req() req: Request,
    @Param('id') definitionId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'exporter');
    return { run: await runReport(definitionId, req.auth.sub) };
  }

  // Historique des runs — reporting.lire.
  @Get('runs')
  async runs(
    @Req() req: Request,
    @Query() query: Record<string, string | undefined>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'lire');
    return { runs: await listReportRuns(str(query.definitionId)) };
  }

  // Re-téléchargement d'une exécution archivée (CSV) — reporting.exporter.
  @Get('runs/:id/download')
  async downloadRun(
    @Req() req: Request,
    @Param('id') runId: string,
    @Res() res: Response
  ): Promise<void> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'exporter');
    const snap = await getRunSnapshot(runId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${snap.fileRef ?? `${snap.type}-${runId.slice(0, 8)}.csv`}"`
    );
    res.send(reportToCsv(snap.data));
  }

  // Export CSV d'une définition exécutée — reporting.exporter. Réponse manuelle
  // (@Res) : headers dynamiques Content-Disposition + corps CSV brut.
  @Get('export')
  async export(
    @Req() req: Request,
    @Query() query: Record<string, string | undefined>,
    @Res() res: Response
  ): Promise<void> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'reporting', 'exporter');
    const definitionId = str(query.definitionId);
    if (!definitionId) {
      throw new HttpError('definitionId est requis.', 400, 'bad_request');
    }
    const { runId, type, data } = await runReport(definitionId, req.auth.sub);
    const csv = reportToCsv(data);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${type}-${runId.slice(0, 8)}.csv"`);
    res.send(csv);
  }
}
