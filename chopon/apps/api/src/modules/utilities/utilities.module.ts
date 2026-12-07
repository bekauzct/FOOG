import { Module, OnModuleInit } from '@nestjs/common';
import { ClockModule } from '../clock/clock.module';
import { TickStageRegistry } from '../clock/tick-stage.registry';
import { ConfigModule } from '../config/config.module';
import { UtilitiesStage } from './utilities.stage';

@Module({
  imports: [ClockModule, ConfigModule],
  providers: [UtilitiesStage],
  exports: [UtilitiesStage],
})
export class UtilitiesModule implements OnModuleInit {
  constructor(private readonly registry: TickStageRegistry, private readonly stage: UtilitiesStage) {}
  onModuleInit() {
    this.registry.register(this.stage);
  }
}
