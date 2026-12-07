/**
 * ECONOMY CONFIG — v1 defaults (ECONOMY.md §10). Stored in economy_config_versions; this file is the seed + type.
 * Money values are in VSOM (whole) here for readability; convert with vsom() at use sites.
 * Never hardcode these numbers elsewhere — read from ConfigApi.get(worldId).
 */
export interface EconomyConfig {
  clock: { realSecondsPerTick: number; ticksPerGameDay: number; gameDaysPerSeason: number };
  currency: { code: 'VSOM'; minorUnits: 100 };
  starter: { bonusVsom: number; starterFeedDays: number; feedSku: string; animalBreed: string };
  market: { feeBp: number; priceBandBp: number };
  npc: { budgetPerActivePlayerVsom: number; maxSharePerSellerBp: number };
  animals: Record<
    string,
    {
      productSku: string; // live animal product sku
      priceVsom: number;
      feedSku: string;
      feedKgPerDay: string; // decimal string
      waterLPerDay: string;
      outputSku: string;
      outputPerDay: string;
      productiveFromDay: number;
      declineFromDay: number;
      serviceFeeVsomPerDay: number;
    }
  >;
  products: Record<string, { npcBasePriceVsom: number }>; // per unit
  utilities: { waterVsomPerL: string; powerVsomPerKwh: string };
  logistics: { vsomPerKm: number; defaultDistanceKm: string; ticksPerKm: string };
}

export const ECONOMY_CONFIG_V1: EconomyConfig = {
  clock: { realSecondsPerTick: 150, ticksPerGameDay: 24, gameDaysPerSeason: 30 },
  currency: { code: 'VSOM', minorUnits: 100 },
  starter: { bonusVsom: 5000, starterFeedDays: 3, feedSku: 'layer_feed', animalBreed: 'layer_hen' },
  market: { feeBp: 200, priceBandBp: 2500 },
  npc: { budgetPerActivePlayerVsom: 2000, maxSharePerSellerBp: 500 },
  animals: {
    layer_hen: {
      productSku: 'layer_hen',
      priceVsom: 3650,
      feedSku: 'layer_feed',
      feedKgPerDay: '0.12',
      waterLPerDay: '0.25',
      outputSku: 'egg',
      outputPerDay: '0.8',
      productiveFromDay: 0, // starter hens are sold already at laying age
      declineFromDay: 300,
      serviceFeeVsomPerDay: 60,
    },
  },
  products: {
    egg: { npcBasePriceVsom: 800 },
    layer_feed: { npcBasePriceVsom: 3750 },
    layer_hen: { npcBasePriceVsom: 3650 },
  },
  utilities: { waterVsomPerL: '2', powerVsomPerKwh: '50' },
  logistics: { vsomPerKm: 20, defaultDistanceKm: '12', ticksPerKm: '0.25' },
};

export interface ConfigApi {
  get(worldId: string): Promise<EconomyConfig>;
}
export const CONFIG_API = Symbol('CONFIG_API');
