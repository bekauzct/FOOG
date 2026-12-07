import { Injectable, Logger } from '@nestjs/common';
import type { TickStage, TickStageRegistryApi } from '../../common/sim/tick-stage';

/** Collects TickStages registered by domain modules in onModuleInit; list() is sorted by order then name. */
@Injectable()
export class TickStageRegistry implements TickStageRegistryApi {
  private readonly log = new Logger('TickStageRegistry');
  private readonly stages = new Map<string, TickStage>();

  register(stage: TickStage): void {
    const existing = this.stages.get(stage.name);
    if (existing && existing !== stage) throw new Error(`Tick stage "${stage.name}" is already registered`);
    this.stages.set(stage.name, stage);
    this.log.debug(`registered stage ${stage.name} (order ${stage.order})`);
  }

  list(): TickStage[] {
    return [...this.stages.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  }
}
