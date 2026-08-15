import { Module } from '@nestjs/common';

import { SavingsController } from './savings.controller.js';

@Module({
  controllers: [SavingsController],
})
export class SavingsModule {}
