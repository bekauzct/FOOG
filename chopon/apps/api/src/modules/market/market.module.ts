import { Module, OnApplicationBootstrap, OnModuleInit, Logger } from '@nestjs/common';
import { DbService } from '../../common/db/db.service';
import { gameWorlds } from '../../db/schema';
import { ClockModule } from '../clock/clock.module';
import { TickStageRegistry } from '../clock/tick-stage.registry';
import { ConfigModule } from '../config/config.module';
import { InventoryModule } from '../inventory/inventory.module';
import { LedgerModule } from '../ledger/ledger.module';
import { LogisticsModule } from '../logistics/logistics.module';
import { MarketNpcService } from './market-npc.service';
import { MarketController, OrdersController } from './market.controller';
import { MarketService } from './market.service';
import { MarketNpcStage, MarketStatsStage } from './market.stages';

@Module({
  imports: [LedgerModule, InventoryModule, ConfigModule, ClockModule, LogisticsModule],
  controllers: [MarketController, OrdersController],
  providers: [MarketService, MarketNpcService, MarketNpcStage, MarketStatsStage],
  exports: [MarketService, MarketNpcService, MarketNpcStage, MarketStatsStage],
})
export class MarketModule implements OnModuleInit, OnApplicationBootstrap {
  private readonly log = new Logger('MarketModule');
  constructor(
    private readonly registry: TickStageRegistry,
    private readonly npcStage: MarketNpcStage,
    private readonly statsStage: MarketStatsStage,
    private readonly npc: MarketNpcService,
    private readonly dbService: DbService,
  ) {}

  onModuleInit() {
    this.registry.register(this.npcStage);
    this.registry.register(this.statsStage);
  }

  /** Make sure NPC orders exist after a (re)start (idempotent per game day). Skipped in tests (use MarketNpcService.runDaily). */
  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test' || process.env.MARKET_NPC_ON_START === 'false') return;
    try {
      const worlds = await this.dbService.db.select({ id: gameWorlds.id }).from(gameWorlds);
      for (const w of worlds) await this.npc.runDaily(w.id);
    } catch (e) {
      this.log.warn(`NPC market bootstrap failed: ${(e as Error).message}`);
    }
  }
}
