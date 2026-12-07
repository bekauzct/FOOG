import { Module } from '@nestjs/common';
import { TICK_STAGE_REGISTRY } from '../../common/sim/tick-stage';
import { ConfigModule } from '../config/config.module';
import { ClockController } from './clock.controller';
import { ClockScheduler } from './clock.scheduler';
import { SimulationService } from './simulation.service';
import { TickStageRegistry } from './tick-stage.registry';

@Module({
  imports: [ConfigModule],
  controllers: [ClockController],
  providers: [
    TickStageRegistry,
    { provide: TICK_STAGE_REGISTRY, useExisting: TickStageRegistry },
    SimulationService,
    ClockScheduler,
  ],
  exports: [TickStageRegistry, TICK_STAGE_REGISTRY, SimulationService, ClockScheduler],
})
export class ClockModule {}
