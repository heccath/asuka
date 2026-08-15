import { Module } from '@nestjs/common';

import { TontinesController } from './tontines.controller.js';

@Module({
  controllers: [TontinesController],
})
export class TontinesModule {}
