// Controller Mobile Money — Phase 7 (fin-B7). Webhook PUBLIC : le fournisseur
// (Wave, Orange Money...) n'a pas de jeton interne — comme le portail
// client, cette route ne passe pas par `gatePermission`. Accuse toujours
// réception (200) même si le rapprochement échoue derrière : voir
// service.ts pour la justification (jamais de retry en boucle côté
// fournisseur pour une erreur permanente).
import { Body, Controller, HttpCode, Post } from '@nestjs/common';

import { HttpError } from '../http-errors.js';

import { receiveMobileMoneyWebhook } from './service.js';

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

@Controller('api/v1/mobile-money')
export class MobileMoneyController {
  @HttpCode(200)
  @Post('webhook')
  async webhook(@Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const provider = str(body.provider);
    const providerTransactionId = str(body.providerTransactionId);
    const contractNo = str(body.contractNo);
    const amount = typeof body.amount === 'number' ? body.amount : Number(body.amount);
    if (!provider || !providerTransactionId || !contractNo || !Number.isFinite(amount)) {
      throw new HttpError(
        'provider, providerTransactionId, contractNo et amount sont requis.',
        400,
        'bad_request'
      );
    }
    const result = await receiveMobileMoneyWebhook({
      provider,
      providerTransactionId,
      contractNo,
      amount,
      rawPayload: body,
    });
    return { payment: result };
  }
}
