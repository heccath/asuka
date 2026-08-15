import { Module } from '@nestjs/common';

import { StructuresController } from './structures.controller.js';

@Module({
  controllers: [StructuresController],
})
export class StructuresModule {}
