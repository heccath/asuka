// RepaymentsModule (SP21, ADR-006).
import { Module } from '@nestjs/common';

import { RepaymentsController } from './repayments.controller.js';

@Module({ controllers: [RepaymentsController] })
export class RepaymentsModule {}
