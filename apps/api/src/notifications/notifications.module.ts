// NotificationsModule (SP21, ADR-006).
import { Module } from '@nestjs/common';

import { NotificationsController } from './notifications.controller.js';

@Module({ controllers: [NotificationsController] })
export class NotificationsModule {}
