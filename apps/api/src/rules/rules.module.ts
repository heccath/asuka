// RulesModule (D7) : règles métier persistées. Les services consommateurs
// importent `getRuleValue` depuis './rules/rules.service.js' (fonction, pas de DI).
import { Module } from '@nestjs/common';

import { RulesController } from './rules.controller.js';

@Module({ controllers: [RulesController] })
export class RulesModule {}
