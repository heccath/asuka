// CollectionsModule (SP21, ADR-006).
import { Module } from '@nestjs/common';

import { CollectionsController } from './collections.controller.js';

@Module({ controllers: [CollectionsController] })
export class CollectionsModule {}
