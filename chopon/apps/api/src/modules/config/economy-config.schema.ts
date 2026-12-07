import { z } from 'zod';
import type { EconomyConfig } from './economy-config';

const decStr = z.string().regex(/^\d+(\.\d+)?$/, 'decimal string');
const nonNegInt = z.number().int().nonnegative();
const vsomNum = z.number().nonnegative();

/** zod mirror of EconomyConfig (economy-config.ts). Strict: unknown keys rejected. */
export const economyConfigSchema = z
  .object({
    clock: z.object({ realSecondsPerTick: z.number().int().positive(), ticksPerGameDay: z.number().int().positive(), gameDaysPerSeason: z.number().int().positive() }).strict(),
    currency: z.object({ code: z.literal('VSOM'), minorUnits: z.literal(100) }).strict(),
    starter: z.object({ bonusVsom: vsomNum, starterFeedDays: nonNegInt, feedSku: z.string().min(1), animalBreed: z.string().min(1) }).strict(),
    market: z.object({ feeBp: z.number().int().min(0).max(10000), priceBandBp: z.number().int().min(0).max(10000) }).strict(),
    npc: z.object({ budgetPerActivePlayerVsom: vsomNum, maxSharePerSellerBp: z.number().int().min(0).max(10000) }).strict(),
    animals: z.record(
      z
        .object({
          productSku: z.string().min(1),
          priceVsom: vsomNum,
          feedSku: z.string().min(1),
          feedKgPerDay: decStr,
          waterLPerDay: decStr,
          outputSku: z.string().min(1),
          outputPerDay: decStr,
          productiveFromDay: nonNegInt,
          declineFromDay: nonNegInt,
          serviceFeeVsomPerDay: vsomNum,
        })
        .strict(),
    ),
    products: z.record(z.object({ npcBasePriceVsom: vsomNum }).strict()),
    utilities: z.object({ waterVsomPerL: decStr, powerVsomPerKwh: decStr }).strict(),
    logistics: z.object({ vsomPerKm: vsomNum, defaultDistanceKm: decStr, ticksPerKm: decStr }).strict(),
  })
  .strict();

// Compile-time check that the schema matches the contract type.
type _Check = z.infer<typeof economyConfigSchema> extends EconomyConfig ? true : never;
export const _economyConfigSchemaMatches: _Check = true;
