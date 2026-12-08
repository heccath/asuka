// Module racine NestJS (ADR-006) — importe tous les modules migrés depuis
// Express (strangler terminé : plus aucun routeur dans main.ts).
import { Module } from '@nestjs/common';

import { AccountingModule } from './accounting/accounting.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BackupsModule } from './backups/backups.module.js';
import { BillingModule } from './billing/billing.module.js';
import { CampaignsModule } from './campaigns/campaigns.module.js';
import { CashModule } from './cash/cash.module.js';
import { ClientPortalController } from './client-portal/client-portal.controller.js';
import { CollectionsModule } from './collections/collections.module.js';
import { LitigationModule } from './collections/litigation.module.js';
import { CreditsModule } from './credits/credits.module.js';
import { DelegationsModule } from './delegations/delegations.module.js';
import { GroupsModule } from './groups/groups.module.js';
import { HealthModule } from './health/health.module.js';
import { ImportsModule } from './imports/imports.module.js';
import { IntegrationsModule } from './integrations/integrations.module.js';
import { KycModule } from './kyc/kyc.module.js';
import { MaintenanceModule } from './maintenance/maintenance.module.js';
import { MeModule } from './me/me.module.js';
import { MobileMoneyController } from './mobile-money/mobile-money.controller.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PortalModule } from './portal/portal.module.js';
import { ProductsModule } from './products/products.module.js';
import { RepaymentsModule } from './repayments/repayments.module.js';
import { ReportingModule } from './reporting/reporting.module.js';
import { RolesModule } from './roles/roles.module.js';
import { RulesModule } from './rules/rules.module.js';
import { SavingsModule } from './savings/savings.module.js';
import { SchedulerModule } from './scheduler/scheduler.module.js';
import { StructuresModule } from './structures/structures.module.js';
import { SyncModule } from './sync/sync.module.js';
import { TenantSettingsModule } from './tenant-settings/tenant-settings.module.js';
import { TontinesModule } from './tontines/tontines.module.js';

@Module({
  imports: [
    HealthModule,
    AuthModule,
    AuditModule,
    MeModule,
    NotificationsModule,
    KycModule,
    CreditsModule,
    CashModule,
    RepaymentsModule,
    CollectionsModule,
    LitigationModule,
    ReportingModule,
    AccountingModule,
    PortalModule,
    ProductsModule,
    IntegrationsModule,
    ImportsModule,
    BackupsModule,
    BillingModule,
    CampaignsModule,
    TenantSettingsModule,
    StructuresModule,
    SavingsModule,
    TontinesModule,
    RolesModule,
    RulesModule,
    DelegationsModule,
    GroupsModule,
    MaintenanceModule,
    SchedulerModule,
    SyncModule,
  ],
  controllers: [ClientPortalController, MobileMoneyController],
})
export class AppModule {}
