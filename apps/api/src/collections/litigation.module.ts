// LitigationModule (SP21, ADR-006).
import { Module } from '@nestjs/common';

import { LitigationController } from './litigation.controller.js';

@Module({ controllers: [LitigationController] })
export class LitigationModule {}
