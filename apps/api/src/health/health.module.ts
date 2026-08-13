// HealthModule (SP21-T3, ADR-006) — 1er routeur migré depuis Express.
import { Module } from '@nestjs/common';

import { HealthController } from './health.controller.js';

@Module({ controllers: [HealthController] })
export class HealthModule {}
