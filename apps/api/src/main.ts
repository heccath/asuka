// Bootstrap API (ADR-006) — NestJS est le framework HTTP, monté sur le moteur
// Express (plateforme par défaut de Nest). La migration « strangler » est
// TERMINÉE : plus aucun routeur Express dans ce fichier — tous les domaines
// sont des controllers Nest (AppModule). Ne restent ici que les middlewares
// transverses (sécurité, observabilité, transaction/tenant) qui s'appliquent à
// toutes les requêtes.
import 'reflect-metadata';

import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';

import { AppModule } from './app.module.js';
import { setOtpSender } from './auth/otp.js';
import { assertSmsGatewayConfigured, buildOtpSender } from './auth/sms-sender.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { metricsAuth, metricsHandler, metricsMiddleware } from './metrics/metrics.js';
import { authenticate } from './middleware/auth.js';
import { establishmentMiddleware } from './middleware/establishment.js';
import {
  corsOptions,
  globalLimiter,
  httpLogger,
  requestId,
  timeoutMiddleware,
} from './middleware/hardening.js';
import { tenantMiddleware } from './middleware/tenant.js';
import { buildNotificationSender, setNotificationSender } from './notifications/service.js';

async function bootstrap(): Promise<void> {
  // Transport des notifications : SMTP si `SMTP_*` / `MAIL_FROM` sont
  // renseignés, console sinon (l'app démarre dans les deux cas).
  setNotificationSender(buildNotificationSender());

  // Canal des codes OTP : SMS si `SMS_PROVIDER_URL` est renseignée, console sinon
  // (développement ; en production la console ne livre rien, cf. auth/otp.ts).
  const otpSender = buildOtpSender();
  if (otpSender) setOtpSender(otpSender);

  // Garde-fail-fast (RG-Q1-FAILFAST, plan-rg-decisions.md §1) : aucun
  // démarrage en production sans passerelle SMS réelle — un OTP qui ne part
  // jamais (cf. ConsoleOtpSender) n'est pas un défaut acceptable pour un
  // client ou un agent qui attend son code de connexion.
  assertSmsGatewayConfigured(process.env, Boolean(otpSender));

  const nestApp = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Les parsers de corps sont montés ci-dessous (express.json limit 1 Mo —
    // security.md §6) ; on désactive celui de Nest pour éviter le doublon.
    bodyParser: false,
  });

  // Derrière un reverse-proxy (Vercel, nginx…), l'IP réelle du client est dans
  // X-Forwarded-For : requis pour le rate limiting par IP (hardening SP9-T1).
  nestApp.set('trust proxy', 1);

  // Sécurité de base + CORS restreint (CORS_ORIGINS).
  nestApp.use(helmet());
  nestApp.use(cors(corsOptions()));
  nestApp.use(express.json({ limit: '1mb' })); // body limit — security.md §6

  // Observabilité (SP9-T3) : requestId + métriques + logs structurés
  nestApp.use(requestId);
  nestApp.use(metricsMiddleware);
  nestApp.use(httpLogger());

  // Santé + métriques (hors auth/tenant — le scrape Prometheus n'a pas de jeton
  // applicatif ; protéger /metrics via METRICS_TOKEN si exposé publiquement).
  nestApp.use('/metrics', metricsAuth, metricsHandler);

  // Authentification optionnelle : rend req.auth disponible en aval (dont la
  // branche « action sensible » de otp/verify) sans bloquer les routes publiques.
  nestApp.use(authenticate());

  // Limiteur global par IP (les routes d'auth gardent leur limiteur strict) +
  // timeout : protège le pool de connexions des requêtes trop lentes.
  nestApp.use(globalLimiter);
  nestApp.use(timeoutMiddleware());

  // Limiteur strict auth (security.md §2) : 10 req/min/IP sur login + OTP,
  // appliqué AVANT les routes Nest — même périmètre que l'ancien routes/auth.ts
  // (login, otp/verify, otp/request ; logout exclu).
  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: 'too_many_requests',
      message: 'Trop de tentatives. Réessayez dans une minute.',
    },
  });
  nestApp.use('/api/v1/auth/login', authLimiter);
  nestApp.use('/api/v1/auth/otp', authLimiter);
  // Espace client : mêmes routes sensibles (saisie de code à 6 chiffres), jusque-là
  // soumises au seul limiteur global de 600 req/min (plan-conformite.md V-01).
  nestApp.use('/api/v1/client/auth', authLimiter);

  // Résolution de l'IMF (PLAN-P3-connexions) : no-op en mono-IMF
  // (ASUKA_CONTROL_URL absent) — doit être monté AVANT tenantMiddleware, qui
  // lit le pool qu'il pose.
  nestApp.use(establishmentMiddleware());

  // Transaction par requête + scopage STRUCTURE (agence), posés ici. Le
  // COMMIT/ROLLBACK est décidé sur le statut de la réponse.
  // Opérateur unique (ADR-007) : plus de session tenant ni d'en-tête tenant.
  nestApp.use(tenantMiddleware());

  // Validation déclarative (DTOs class-validator, à venir) — souple au départ
  // (whitelist off) pour ne pas casser le contrat, puis durcissement progressif.
  nestApp.useGlobalPipes(
    new ValidationPipe({ transform: true, whitelist: false, forbidNonWhitelisted: false })
  );

  // Contrat d'erreurs { error, message } : reproduit l'ancien errorHandler
  // Express (404 → not_found, 5xx → « Erreur interne. » + log structuré).
  nestApp.useGlobalFilters(new AllExceptionsFilter());

  await nestApp.init();

  const port = Number(process.env.PORT) || 4004;
  await nestApp.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`🚀 Server running on http://localhost:${port}`);
  });
}

void bootstrap();
