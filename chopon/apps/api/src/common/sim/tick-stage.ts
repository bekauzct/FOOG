/**
 * TICK STAGE CONTRACT — owned by the lead. The clock module runs registered stages in `order` each tick.
 *
 * A module registers a stage by providing it under the TICK_STAGES multi-token:
 *   providers: [MyStage, { provide: TICK_STAGES, useExisting: MyStage, multi: true }]   // see note below
 * NestJS has no native multi-providers, so instead each module exports its stage class and the clock module
 * collects them via TickStageRegistry.register(stage) in the module's onModuleInit():
 *
 *   constructor(private registry: TickStageRegistry, private stage: MyStage) {}
 *   onModuleInit() { this.registry.register(this.stage); }
 *
 * Order (ECONOMY.md §4): 10 clock/weather · 30 utilities · 40 animal consumption · 50 animal productivity
 * · 70 production · 80 logistics · 90 workforce · 100 expiration · 110 finance (daily) · 120 market stats · 130 notifications
 *
 * Idempotency: a stage MUST be safe to re-run for the same (worldId, tick). Use deterministic idempotency keys
 * like `tick:${worldId}:${tick}:${stage}:${entityId}` for ledger posts and unique keys (e.g. feeding_records(batch_id, game_tick)).
 * Each stage runs in its own transaction(s); a stage may split work into batches with its own transactions.
 */
import type { DbService } from '../db/db.service';

export interface TickContext {
  worldId: string;
  tick: bigint; // the tick being processed (already incremented)
  ticksPerGameDay: number;
  gameDay: bigint; // tick / ticksPerGameDay
  isDayEnd: boolean; // tick % ticksPerGameDay === 0 → daily settlement stages run
  seed: (entityId: string) => number; // deterministic pseudo-random in [0,1) from (worldId, tick, entityId)
}

export interface TickStage {
  readonly name: string; // unique, e.g. 'animals.consumption'
  readonly order: number;
  run(db: DbService, ctx: TickContext): Promise<void>;
}

export const TICK_STAGE_REGISTRY = Symbol('TICK_STAGE_REGISTRY');

export interface TickStageRegistryApi {
  register(stage: TickStage): void;
  list(): TickStage[]; // sorted by order
}
