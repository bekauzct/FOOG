import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { DbModule } from './common/db/db.service';
import { AllExceptionsFilter } from './common/http/all-exceptions.filter';
import { HealthController } from './common/http/health.controller';
import { OutboxRelay } from './common/events/outbox.relay';
import { IdentityModule } from './modules/identity/identity.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { IdempotencyInterceptor } from './modules/ledger/idempotency.interceptor';
import { CatalogModule } from './modules/catalog/catalog.module';
import { ConfigModule } from './modules/config/config.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { ClockModule } from './modules/clock/clock.module';
import { UtilitiesModule } from './modules/utilities/utilities.module';
import { AnimalsModule } from './modules/animals/animals.module';
import { InvestmentModule } from './modules/investment/investment.module';
import { MarketModule } from './modules/market/market.module';
import { LogisticsModule } from './modules/logistics/logistics.module';

export const DOMAIN_MODULES = [
  IdentityModule, LedgerModule, CatalogModule, ConfigModule, InventoryModule,
  ClockModule, UtilitiesModule, AnimalsModule, InvestmentModule, MarketModule, LogisticsModule,
];

@Module({
  imports: [
    DbModule,
    // Global default: 300 req/min per IP; tighter limits via @Throttle on auth & money endpoints.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    ...DOMAIN_MODULES,
  ],
  controllers: [HealthController],
  providers: [
    OutboxRelay,
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useExisting: IdempotencyInterceptor },
  ],
})
export class AppModule {}
