// ReportingModule (SP21, ADR-006).
import { Module } from '@nestjs/common';

import { ReportingController } from './reporting.controller.js';

@Module({ controllers: [ReportingController] })
export class ReportingModule {}
