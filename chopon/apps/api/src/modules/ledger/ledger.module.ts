import { Module } from '@nestjs/common';
import { IdempotencyInterceptor } from './idempotency.interceptor';
import { LEDGER_API } from './ledger.contract';
import { LedgerController } from './ledger.controller';
import { LedgerService } from './ledger.service';
import { ReconciliationService } from './reconciliation.service';

/**
 * Ledger module. DbService comes from the global DbModule.
 * To enforce @Idempotent() app-wide, the lead registers:
 *   { provide: APP_INTERCEPTOR, useExisting: IdempotencyInterceptor }  (or useClass) in AppModule.
 */
@Module({
  controllers: [LedgerController],
  providers: [LedgerService, { provide: LEDGER_API, useExisting: LedgerService }, ReconciliationService, IdempotencyInterceptor],
  exports: [LedgerService, LEDGER_API, ReconciliationService, IdempotencyInterceptor],
})
export class LedgerModule {}
