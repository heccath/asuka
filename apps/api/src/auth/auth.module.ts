// AuthModule (SP21, ADR-006).
import { Module } from '@nestjs/common';

import { AuthController } from './auth.controller.js';

@Module({ controllers: [AuthController] })
export class AuthModule {}
