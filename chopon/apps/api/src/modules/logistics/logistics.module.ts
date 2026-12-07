import { Module, OnModuleInit } from '@nestjs/common';
import { ClockModule } from '../clock/clock.module';
import { TickStageRegistry } from '../clock/tick-stage.registry';
import { ConfigModule } from '../config/config.module';
import { InventoryModule } from '../inventory/inventory.module';
import { LedgerModule } from '../ledger/ledger.module';
import { LogisticsController } from './logistics.controller';
import { LogisticsService } from './logistics.service';
import { LogisticsStage } from './logistics.stage';

@Module({
  imports: [LedgerModule, InventoryModule, ConfigModule, ClockModule],
  controllers: [LogisticsController],
  providers: [LogisticsService, LogisticsStage],
  exports: [LogisticsService, LogisticsStage],
})
export class LogisticsModule implements OnModuleInit {
  constructor(private readonly registry: TickStageRegistry, private readonly stage: LogisticsStage) {}
  onModuleInit() {
    this.registry.register(this.stage);
  }
}
