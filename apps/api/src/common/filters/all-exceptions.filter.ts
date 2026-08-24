// Filtre d'exceptions global (SP21-T1, ADR-006) — reproduit EXACTEMENT le
// contrat d'erreur de l'ancien errorHandler Express (ex-apps/api/src/index.ts) :
//
//   { error: <code>, message: <message> }
//
//   - erreurs métier (AuthError, HttpError) : status + code + message ;
//   - exceptions Nest (HttpException) : statut + message ; 404 → not_found ;
//   - erreurs inconnues : 500 { error: 'internal_error', message: 'Erreur interne.' }.
//
// Les 5xx sont journalisés de façon structurée (logError) avec le requestId
// pour la corrélation — même comportement qu'avant la migration.
import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';

import { logError, logWarn } from '../../middleware/hardening.js';

interface ErrLike {
  status?: unknown;
  code?: unknown;
  message?: unknown;
}

// Littéraux numériques (et non l'enum HttpStatus) : la comparaison enum↔number
// déclenche @typescript-eslint/no-unsafe-enum-comparison.
function statusToCode(status: number): string {
  switch (status) {
    case 400:
      return 'bad_request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 409:
      return 'conflict';
    case 429:
      return 'too_many_requests';
    default:
      return 'error';
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    let status: number;
    let code: string;
    let message: string;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (status === 404) {
        // Contrat du 404 Express historique : JSON { error: 'not_found', ... }.
        code = 'not_found';
        message = 'Route introuvable.';
      } else if (typeof body === 'string') {
        code = statusToCode(status);
        message = body;
      } else {
        const b = body as Record<string, unknown>;
        code = typeof b.error === 'string' ? b.error : statusToCode(status);
        message = typeof b.message === 'string' ? b.message : 'Erreur.';
      }
    } else {
      const e = exception as ErrLike | undefined;
      status = typeof e?.status === 'number' ? e.status : 500;
      code = typeof e?.code === 'string' ? e.code : 'internal_error';
      message =
        status >= 500 ? 'Erreur interne.' : typeof e?.message === 'string' ? e.message : 'Erreur.';
    }

    if (status >= 500) {
      logError(exception, req);
    } else if (status >= 400) {
      // Erreurs métier : une ligne compacte pour corréler avec l'UI.
      logWarn(req, status, code, message);
    }
    res.status(status).json({ error: code, message });
  }
}
