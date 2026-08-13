// PortalModule (SP21, ADR-006).
import { Module } from '@nestjs/common';

import { PortalController } from './portal.controller.js';

@Module({ controllers: [PortalController] })
export class PortalModule {}
