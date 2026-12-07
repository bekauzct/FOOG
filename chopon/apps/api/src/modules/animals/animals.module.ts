import { Module, OnModuleInit } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { ClockModule } from '../clock/clock.module';
import { TickStageRegistry } from '../clock/tick-stage.registry';
import { ConfigModule } from '../config/config.module';
import { InventoryModule } from '../inventory/inventory.module';
import { LedgerModule } from '../ledger/ledger.module';
import { AnimalsController } from './animals.controller';
import { AnimalsService } from './animals.service';
import { AnimalConsumptionStage, AnimalProductivityStage, AnimalServiceFeeStage } from './animals.stages';

@Module({
  imports: [ClockModule, ConfigModule, InventoryModule, CatalogModule, LedgerModule],
  controllers: [AnimalsController],
  providers: [AnimalsService, AnimalConsumptionStage, AnimalProductivityStage, AnimalServiceFeeStage],
  exports: [AnimalsService, AnimalConsumptionStage, AnimalProductivityStage, AnimalServiceFeeStage],
})
export class AnimalsModule implements OnModuleInit {
  constructor(
    private readonly registry: TickStageRegistry,
    private readonly consumption: AnimalConsumptionStage,
    private readonly productivity: AnimalProductivityStage,
    private readonly serviceFee: AnimalServiceFeeStage,
  ) {}

  onModuleInit() {
    this.registry.register(this.consumption);
    this.registry.register(this.productivity);
    this.registry.register(this.serviceFee);
  }
}
