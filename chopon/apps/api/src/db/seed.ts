/**
 * World seed — idempotent (safe to run any number of times). Upserts by stable codes / skus / names.
 * Creates reference data + NPC organizations, businesses, buildings, warehouses and vehicles.
 * Does NOT create any initial stock or money (genesis is runtime behaviour).
 *
 * CLI: `npm run seed` (seeds world 'main' using DATABASE_URL from .env).
 */
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../common/db/db.service';
import type { Tx } from '../common/db/tx';
import { ECONOMY_CONFIG_V1 } from '../modules/config/economy-config';
import * as s from './schema';

export interface SeedResult {
  worldId: string;
  orgs: {
    system: string;
    npcHatchery: string;
    npcFeedMill: string;
    npcFarm: string;
    npcGrocery: string;
    npcLogistics: string;
    npcUtilities: string;
  };
  warehouses: { hatchery: string; feedMill: string; farmFeed: string; farmEggs: string; grocery: string };
  buildings: { henhouse: string };
  businesses: {
    hatchery: string;
    feedMill: string;
    farm: string;
    grocery: string;
    logistics: string;
    utilityWater: string;
    utilityPower: string;
  };
  vehicles: { truck: string; reefer: string };
  products: { layerHen: string; layerFeed: string; egg: string; water: string; electricity: string };
  breeds: { layerHen: string };
  locations: { toshkent: string; samarqand: string; namangan: string };
}

const UNITS: { code: string; name: string }[] = [
  { code: 'kg', name: 'kilogramm' },
  { code: 'l', name: 'litr' },
  { code: 'pcs', name: 'dona' },
  { code: 'head', name: 'bosh' },
  { code: 'kwh', name: 'kVt·soat' },
  { code: 'm3', name: 'kub metr' },
];

const PRODUCTS = [
  { sku: 'layer_hen', nameKey: 'product.layer_hen', unit: 'head', category: 'animals', storageClass: 'live', perishable: false, shelfLifeTicks: null },
  { sku: 'layer_feed', nameKey: 'product.layer_feed', unit: 'kg', category: 'feed', storageClass: 'dry', perishable: true, shelfLifeTicks: 60 * 24 },
  { sku: 'egg', nameKey: 'product.egg', unit: 'pcs', category: 'finished', storageClass: 'cold', perishable: true, shelfLifeTicks: 30 * 24 },
  { sku: 'water', nameKey: 'product.water', unit: 'l', category: 'utility', storageClass: 'none', perishable: false, shelfLifeTicks: null },
  { sku: 'electricity', nameKey: 'product.electricity', unit: 'kwh', category: 'utility', storageClass: 'none', perishable: false, shelfLifeTicks: null },
] as const;

const LOCATIONS = [
  { key: 'toshkent', name: 'Toshkent', region: 'Toshkent shahri', lat: '41.311081', lng: '69.240562' },
  { key: 'samarqand', name: 'Samarqand', region: 'Samarqand viloyati', lat: '39.654000', lng: '66.975000' },
  { key: 'namangan', name: 'Namangan', region: 'Namangan viloyati', lat: '40.998300', lng: '71.672600' },
] as const;

type LocKey = (typeof LOCATIONS)[number]['key'];

async function upsertOrg(tx: Tx, worldId: string, code: string, name: string, kind: 'system' | 'npc'): Promise<string> {
  const [row] = await tx
    .insert(s.organizations)
    .values({ worldId, code, name, kind })
    .onConflictDoUpdate({ target: [s.organizations.worldId, s.organizations.code], set: { name, kind } })
    .returning({ id: s.organizations.id });
  return row.id;
}

async function ensureBusiness(tx: Tx, orgId: string, businessType: string, name: string, locationId: string): Promise<string> {
  const [found] = await tx
    .select({ id: s.businesses.id })
    .from(s.businesses)
    .where(and(eq(s.businesses.orgId, orgId), eq(s.businesses.businessType, businessType)))
    .limit(1);
  if (found) return found.id;
  const [row] = await tx.insert(s.businesses).values({ orgId, businessType, name, locationId }).returning({ id: s.businesses.id });
  return row.id;
}

async function ensureBuilding(tx: Tx, orgId: string, businessId: string, buildingType: string, capacity: number): Promise<string> {
  const [found] = await tx
    .select({ id: s.buildings.id })
    .from(s.buildings)
    .where(and(eq(s.buildings.businessId, businessId), eq(s.buildings.buildingType, buildingType)))
    .limit(1);
  if (found) return found.id;
  const [row] = await tx.insert(s.buildings).values({ orgId, businessId, buildingType, capacity }).returning({ id: s.buildings.id });
  return row.id;
}

async function ensureWarehouse(
  tx: Tx,
  v: { orgId: string; locationId: string; name: string; warehouseType: string; storageClass: string; capacity: string },
): Promise<string> {
  const [found] = await tx
    .select({ id: s.warehouses.id })
    .from(s.warehouses)
    .where(and(eq(s.warehouses.orgId, v.orgId), eq(s.warehouses.name, v.name)))
    .limit(1);
  if (found) return found.id;
  const [row] = await tx.insert(s.warehouses).values(v).returning({ id: s.warehouses.id });
  return row.id;
}

async function ensureVehicle(
  tx: Tx,
  v: { orgId: string; name: string; capacityKg: string; speedKmTick: string; fuelLKm: string; refrigerated: boolean },
): Promise<string> {
  const [found] = await tx
    .select({ id: s.vehicles.id })
    .from(s.vehicles)
    .where(and(eq(s.vehicles.orgId, v.orgId), eq(s.vehicles.name, v.name)))
    .limit(1);
  if (found) return found.id;
  const [row] = await tx.insert(s.vehicles).values(v).returning({ id: s.vehicles.id });
  return row.id;
}

export async function seedWorld(db: Database, worldCode = 'main'): Promise<SeedResult> {
  return db.transaction(async (tx) => {
    // Serialize concurrent seeds (lookup-then-insert for tables without unique keys).
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('chopon:seed'))`);

    // ── Global reference data ──
    await tx.insert(s.currencies).values({ code: 'VSOM', minorUnits: 100 }).onConflictDoUpdate({
      target: s.currencies.code,
      set: { minorUnits: 100 },
    });
    for (const u of UNITS) {
      await tx.insert(s.measurementUnits).values(u).onConflictDoUpdate({ target: s.measurementUnits.code, set: { name: u.name } });
    }
    const productIds: Record<string, string> = {};
    for (const p of PRODUCTS) {
      const values = { ...p };
      const [row] = await tx
        .insert(s.products)
        .values(values)
        .onConflictDoUpdate({
          target: s.products.sku,
          set: {
            nameKey: p.nameKey,
            unit: p.unit,
            category: p.category,
            storageClass: p.storageClass,
            perishable: p.perishable,
            shelfLifeTicks: p.shelfLifeTicks,
          },
        })
        .returning({ id: s.products.id });
      productIds[p.sku] = row.id;
    }
    const [breed] = await tx
      .insert(s.animalBreeds)
      .values({ code: 'layer_hen', species: 'chicken', nameKey: 'breed.layer_hen' })
      .onConflictDoUpdate({ target: s.animalBreeds.code, set: { species: 'chicken', nameKey: 'breed.layer_hen' } })
      .returning({ id: s.animalBreeds.id });
    for (const code of ['user', 'admin', 'super_admin']) {
      await tx.insert(s.roles).values({ code }).onConflictDoNothing({ target: s.roles.code });
    }

    // ── World, clock, config ──
    const [world] = await tx
      .insert(s.gameWorlds)
      .values({ code: worldCode, name: worldCode === 'main' ? "Cho'pon dunyosi" : `Dunyo: ${worldCode}` })
      .onConflictDoUpdate({ target: s.gameWorlds.code, set: { code: worldCode } })
      .returning({ id: s.gameWorlds.id });
    const worldId = world.id;

    await tx
      .insert(s.gameClock)
      .values({
        worldId,
        ticksPerGameDay: ECONOMY_CONFIG_V1.clock.ticksPerGameDay,
        realSecondsPerTick: ECONOMY_CONFIG_V1.clock.realSecondsPerTick,
      })
      .onConflictDoNothing({ target: s.gameClock.worldId }); // never reset a running clock

    const [anyCfg] = await tx
      .select({ id: s.economyConfigVersions.id })
      .from(s.economyConfigVersions)
      .where(eq(s.economyConfigVersions.worldId, worldId))
      .limit(1);
    if (!anyCfg) {
      await tx.insert(s.economyConfigVersions).values({
        worldId,
        version: 1,
        payload: ECONOMY_CONFIG_V1,
        status: 'active',
        note: 'v1 seed (ECONOMY.md §10)',
        activatedAt: new Date(),
      });
    }

    // ── Locations ──
    const loc = {} as Record<LocKey, string>;
    for (const l of LOCATIONS) {
      const [found] = await tx
        .select({ id: s.locations.id })
        .from(s.locations)
        .where(and(eq(s.locations.worldId, worldId), eq(s.locations.name, l.name)))
        .limit(1);
      if (found) loc[l.key] = found.id;
      else {
        const [row] = await tx
          .insert(s.locations)
          .values({ worldId, name: l.name, region: l.region, lat: l.lat, lng: l.lng })
          .returning({ id: s.locations.id });
        loc[l.key] = row.id;
      }
    }

    // ── Organizations ──
    const orgs = {
      system: await upsertOrg(tx, worldId, 'system', 'Tizim', 'system'),
      npcHatchery: await upsertOrg(tx, worldId, 'npc_hatchery', 'Inkubator (NPC)', 'npc'),
      npcFeedMill: await upsertOrg(tx, worldId, 'npc_feed_mill', 'Yem zavodi (NPC)', 'npc'),
      npcFarm: await upsertOrg(tx, worldId, 'npc_farm', 'Parranda fermasi (NPC)', 'npc'),
      npcGrocery: await upsertOrg(tx, worldId, 'npc_grocery', 'Oziq-ovqat do‘koni (NPC)', 'npc'),
      npcLogistics: await upsertOrg(tx, worldId, 'npc_logistics', 'Logistika (NPC)', 'npc'),
      npcUtilities: await upsertOrg(tx, worldId, 'npc_utilities', 'Kommunal xizmatlar (NPC)', 'npc'),
    };

    // ── Businesses ──
    const businesses = {
      hatchery: await ensureBusiness(tx, orgs.npcHatchery, 'hatchery', 'Samarqand inkubatori', loc.samarqand),
      feedMill: await ensureBusiness(tx, orgs.npcFeedMill, 'feed_mill', 'Namangan yem zavodi', loc.namangan),
      farm: await ensureBusiness(tx, orgs.npcFarm, 'poultry_farm', 'Toshkent parranda fermasi', loc.toshkent),
      grocery: await ensureBusiness(tx, orgs.npcGrocery, 'grocery', 'Toshkent oziq-ovqat do‘koni', loc.toshkent),
      logistics: await ensureBusiness(tx, orgs.npcLogistics, 'logistics', 'Toshkent logistika', loc.toshkent),
      utilityWater: await ensureBusiness(tx, orgs.npcUtilities, 'utility_water', 'Suvoqova', loc.toshkent),
      utilityPower: await ensureBusiness(tx, orgs.npcUtilities, 'utility_power', 'Elektr tarmoqlari', loc.toshkent),
    };

    const buildings = {
      henhouse: await ensureBuilding(tx, orgs.npcFarm, businesses.farm, 'henhouse', 100000),
    };

    // ── Warehouses ── (investor batches are owned by the investor but stored in npc_farm's warehouses)
    const warehouses = {
      hatchery: await ensureWarehouse(tx, {
        orgId: orgs.npcHatchery, locationId: loc.samarqand, name: 'Inkubator: tirik hayvonlar', warehouseType: 'general', storageClass: 'live', capacity: '1000000.0000',
      }),
      feedMill: await ensureWarehouse(tx, {
        orgId: orgs.npcFeedMill, locationId: loc.namangan, name: 'Yem zavodi: quruq ombor', warehouseType: 'feed', storageClass: 'dry', capacity: '10000000.0000',
      }),
      farmFeed: await ensureWarehouse(tx, {
        orgId: orgs.npcFarm, locationId: loc.toshkent, name: 'Ferma: yem ombori', warehouseType: 'feed', storageClass: 'dry', capacity: '1000000.0000',
      }),
      farmEggs: await ensureWarehouse(tx, {
        orgId: orgs.npcFarm, locationId: loc.toshkent, name: 'Ferma: tuxum sovutgichi', warehouseType: 'cold', storageClass: 'cold', capacity: '10000000.0000',
      }),
      grocery: await ensureWarehouse(tx, {
        orgId: orgs.npcGrocery, locationId: loc.toshkent, name: 'Do‘kon: sovutgich', warehouseType: 'cold', storageClass: 'cold', capacity: '10000000.0000',
      }),
    };

    const vehicles = {
      truck: await ensureVehicle(tx, {
        orgId: orgs.npcLogistics, name: 'Isuzu NQR (yuk)', capacityKg: '5000.0000', speedKmTick: '40.00', fuelLKm: '0.1800', refrigerated: false,
      }),
      reefer: await ensureVehicle(tx, {
        orgId: orgs.npcLogistics, name: 'Isuzu NPR (sovutgichli)', capacityKg: '3000.0000', speedKmTick: '40.00', fuelLKm: '0.2000', refrigerated: true,
      }),
    };

    return {
      worldId,
      orgs,
      warehouses,
      buildings,
      businesses,
      vehicles,
      products: {
        layerHen: productIds.layer_hen,
        layerFeed: productIds.layer_feed,
        egg: productIds.egg,
        water: productIds.water,
        electricity: productIds.electricity,
      },
      breeds: { layerHen: breed.id },
      locations: loc,
    };
  });
}

// ── CLI ──
if (require.main === module) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('dotenv/config');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Pool } = require('pg') as typeof import('pg');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { drizzle } = require('drizzle-orm/node-postgres') as typeof import('drizzle-orm/node-postgres');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool, { schema: s });
  const code = process.argv[2] ?? 'main';
  seedWorld(db, code)
    .then((r) => {
      console.log(JSON.stringify(r, null, 2));
      return pool.end();
    })
    .catch(async (e) => {
      console.error(e);
      await pool.end();
      process.exit(1);
    });
}
