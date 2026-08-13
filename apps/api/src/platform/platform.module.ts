// PlatformModule (SP21, ADR-006).
import { Module } from '@nestjs/common';

import { PlatformController } from './platform.controller.js';

@Module({ controllers: [PlatformController] })
export class PlatformModule {}
