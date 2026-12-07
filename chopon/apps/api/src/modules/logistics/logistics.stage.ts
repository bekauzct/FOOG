import { Injectable } from '@nestjs/common';
import type { DbService } from '../../common/db/db.service';
import type { TickContext, TickStage } from '../../common/sim/tick-stage';
import { LogisticsService } from './logistics.service';

/** 'logistics' (order 80): pending → in_transit at depart; due shipments delivered + trades settled. */
@Injectable()
export class LogisticsStage implements TickStage {
  readonly name = 'logistics';
  readonly order = 80;
  constructor(private readonly logistics: LogisticsService) {}

  async run(_db: DbService, ctx: TickContext): Promise<void> {
    await this.logistics.processTick(ctx);
  }
}
