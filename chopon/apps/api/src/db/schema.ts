/**
 * Cho'pon AI — MVP schema (Drizzle ORM). Lead-owned: do NOT edit from module agents.
 * Money: bigint tiyin (mode 'bigint'). Quantities: numeric(20,4) — returned as string, wrap with D() from common/money.
 * Raw SQL guarantees (triggers, CHECKs, generated `available` column) live in drizzle/0001_constraints.sql.
 */
import { sql } from 'drizzle-orm';
import {
  bigint, boolean, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date());
const money = (name: string) => bigint(name, { mode: 'bigint' });
const qty = (name: string) => numeric(name, { precision: 20, scale: 4 });
const tick = (name: string) => bigint(name, { mode: 'bigint' });

// ───────────────────────── Identity ─────────────────────────

export const users = pgTable('users', {
  id: id(),
  telegramId: bigint('telegram_id', { mode: 'bigint' }).unique(),
  phone: text('phone').unique(),
  name: text('name').notNull(),
  locale: text('locale').notNull().default('uz'),
  status: text('status').notNull().default('active'), // active | blocked
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const roles = pgTable('roles', {
  id: id(),
  code: text('code').notNull().unique(), // user | admin | super_admin
});

export const permissions = pgTable('permissions', {
  id: id(),
  code: text('code').notNull().unique(),
});

export const userRoles = pgTable('user_roles', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  roleId: uuid('role_id').notNull().references(() => roles.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.userId, t.roleId] })]);

export const rolePermissions = pgTable('role_permissions', {
  roleId: uuid('role_id').notNull().references(() => roles.id, { onDelete: 'cascade' }),
  permissionId: uuid('permission_id').notNull().references(() => permissions.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })]);

export const sessions = pgTable('sessions', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  familyId: uuid('family_id').notNull(),
  refreshHash: text('refresh_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  userAgent: text('user_agent'),
  createdAt: createdAt(),
}, (t) => [index('ix_sessions_user').on(t.userId), index('ix_sessions_family').on(t.familyId)]);

export const loginNonces = pgTable('login_nonces', {
  nonce: text('nonce').primaryKey(),
  telegramId: bigint('telegram_id', { mode: 'bigint' }),
  phone: text('phone'),
  name: text('name'),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

// ───────────────────────── World & organizations ─────────────────────────

export const gameWorlds = pgTable('game_worlds', {
  id: id(),
  code: text('code').notNull().unique(), // main | demo | test
  name: text('name').notNull(),
  createdAt: createdAt(),
});

export const organizations = pgTable('organizations', {
  id: id(),
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('player'), // player | npc | system
  code: text('code'), // stable code for npc/system orgs
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('ux_org_world_code').on(t.worldId, t.code), index('ix_org_world').on(t.worldId)]);

export const organizationMembers = pgTable('organization_members', {
  orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  memberRole: text('member_role').notNull(), // owner | manager | accountant | operator | viewer
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.orgId, t.userId] }), index('ix_member_user').on(t.userId)]);

export const locations = pgTable('locations', {
  id: id(),
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  name: text('name').notNull(),
  region: text('region').notNull(),
  lat: numeric('lat', { precision: 9, scale: 6 }).notNull(),
  lng: numeric('lng', { precision: 9, scale: 6 }).notNull(),
  createdAt: createdAt(),
});

export const businesses = pgTable('businesses', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id),
  businessType: text('business_type').notNull(), // poultry_farm | feed_mill | hatchery | grocery | logistics | utility_power | utility_water
  name: text('name').notNull(),
  locationId: uuid('location_id').notNull().references(() => locations.id),
  status: text('status').notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('ix_business_org').on(t.orgId)]);

export const buildings = pgTable('buildings', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id),
  businessId: uuid('business_id').notNull().references(() => businesses.id),
  buildingType: text('building_type').notNull(), // henhouse | warehouse | cold_storage
  capacity: integer('capacity').notNull(),
  status: text('status').notNull().default('active'),
  createdAt: createdAt(),
}, (t) => [index('ix_building_org').on(t.orgId)]);

// ───────────────────────── Config ─────────────────────────

export const economyConfigVersions = pgTable('economy_config_versions', {
  id: id(),
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  version: integer('version').notNull(),
  payload: jsonb('payload').notNull(),
  status: text('status').notNull().default('draft'), // draft | active | retired
  note: text('note'),
  createdBy: uuid('created_by'),
  activatedAt: timestamp('activated_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('ux_config_world_version').on(t.worldId, t.version)]);

export const featureFlags = pgTable('feature_flags', {
  key: text('key').primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  updatedAt: updatedAt(),
});

// ───────────────────────── Ledger ─────────────────────────

export const currencies = pgTable('currencies', {
  code: text('code').primaryKey(), // VSOM only
  minorUnits: integer('minor_units').notNull(),
});

export const ledgerAccounts = pgTable('ledger_accounts', {
  id: id(),
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  orgId: uuid('org_id').references(() => organizations.id), // NULL = system account
  code: text('code').notNull(),
  type: text('type').notNull(), // asset | liability | equity | revenue | expense
  currency: text('currency').notNull().default('VSOM').references(() => currencies.code),
  balance: money('balance').notNull().default(sql`0`),
  allowNegative: boolean('allow_negative').notNull().default(false),
  version: integer('version').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  // NULLS NOT DISTINCT so system accounts (org_id NULL) are unique per world+code
  unique('ux_ledger_account').on(t.worldId, t.orgId, t.code, t.currency).nullsNotDistinct(),
  index('ix_ledger_account_org').on(t.orgId),
]);

export const journalEntries = pgTable('journal_entries', {
  id: id(),
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  txType: text('tx_type').notNull(),
  referenceType: text('reference_type'),
  referenceId: uuid('reference_id'),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  gameTick: tick('game_tick'),
  status: text('status').notNull().default('posted'),
  memo: text('memo'),
  reversalOf: uuid('reversal_of').unique(),
  createdAt: createdAt(),
}, (t) => [index('ix_journal_ref').on(t.referenceType, t.referenceId)]);

export const ledgerPostings = pgTable('ledger_postings', {
  id: id(),
  entryId: uuid('entry_id').notNull().references(() => journalEntries.id),
  accountId: uuid('account_id').notNull().references(() => ledgerAccounts.id),
  amount: money('amount').notNull(), // + debit / - credit
  currency: text('currency').notNull().default('VSOM'),
  createdAt: createdAt(),
}, (t) => [index('ix_posting_account').on(t.accountId, t.createdAt), index('ix_posting_entry').on(t.entryId)]);

export const idempotencyKeys = pgTable('idempotency_keys', {
  userId: uuid('user_id').notNull(),
  key: text('key').notNull(),
  requestHash: text('request_hash').notNull(),
  status: text('status').notNull().default('in_progress'), // in_progress | done
  responseCode: integer('response_code'),
  responseBody: jsonb('response_body'),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.userId, t.key] })]);

// ───────────────────────── Catalog & Inventory ─────────────────────────

export const measurementUnits = pgTable('measurement_units', {
  code: text('code').primaryKey(), // kg | l | pcs | head | kwh | m3
  name: text('name').notNull(),
});

export const products = pgTable('products', {
  id: id(),
  sku: text('sku').notNull().unique(),
  nameKey: text('name_key').notNull(),
  category: text('category').notNull(), // animals | feed | finished | utility | raw
  unit: text('unit').notNull().references(() => measurementUnits.code),
  storageClass: text('storage_class').notNull(), // dry | cold | live | liquid | none
  perishable: boolean('perishable').notNull().default(false),
  shelfLifeTicks: integer('shelf_life_ticks'),
  createdAt: createdAt(),
});

export const warehouses = pgTable('warehouses', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id),
  locationId: uuid('location_id').notNull().references(() => locations.id),
  name: text('name').notNull(),
  warehouseType: text('warehouse_type').notNull(), // general | feed | cold | grain
  storageClass: text('storage_class').notNull(),
  capacity: qty('capacity').notNull(),
  createdAt: createdAt(),
}, (t) => [index('ix_warehouse_org').on(t.orgId)]);

export const inventoryBatches = pgTable('inventory_batches', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id),
  warehouseId: uuid('warehouse_id').notNull().references(() => warehouses.id),
  productId: uuid('product_id').notNull().references(() => products.id),
  quantity: qty('quantity').notNull(),
  reserved: qty('reserved').notNull().default('0'),
  // `available` = quantity - reserved: GENERATED column added in raw SQL; read it via sql`available`
  quality: integer('quality').notNull().default(100),
  costBasis: money('cost_basis').notNull().default(sql`0`), // total tiyin for remaining quantity
  producedTick: tick('produced_tick').notNull().default(sql`0`),
  expiresTick: tick('expires_tick'),
  version: integer('version').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('ix_batch_org_product').on(t.orgId, t.productId, t.warehouseId)]);

export const inventoryMovements = pgTable('inventory_movements', {
  id: id(),
  batchId: uuid('batch_id').notNull().references(() => inventoryBatches.id),
  delta: qty('delta').notNull(),
  costDelta: money('cost_delta').notNull().default(sql`0`),
  reason: text('reason').notNull(),
  sourceType: text('source_type'),
  sourceId: uuid('source_id'),
  gameTick: tick('game_tick'),
  createdAt: createdAt(),
}, (t) => [index('ix_movement_batch').on(t.batchId), index('ix_movement_source').on(t.sourceType, t.sourceId)]);

export const inventoryReservations = pgTable('inventory_reservations', {
  id: id(),
  batchId: uuid('batch_id').notNull().references(() => inventoryBatches.id),
  quantity: qty('quantity').notNull(),
  holderType: text('holder_type').notNull(), // market_order | production_job | shipment | animal_feed
  holderId: uuid('holder_id').notNull(),
  status: text('status').notNull().default('active'), // active | consumed | released
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('ix_reservation_holder').on(t.holderType, t.holderId)]);

// ───────────────────────── Simulation ─────────────────────────

export const gameClock = pgTable('game_clock', {
  worldId: uuid('world_id').primaryKey().references(() => gameWorlds.id),
  currentTick: tick('current_tick').notNull().default(sql`0`),
  ticksPerGameDay: integer('ticks_per_game_day').notNull().default(24),
  realSecondsPerTick: integer('real_seconds_per_tick').notNull().default(150),
  paused: boolean('paused').notNull().default(false),
  updatedAt: updatedAt(),
});

export const simulationTicks = pgTable('simulation_ticks', {
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  tickNo: tick('tick_no').notNull(),
  status: text('status').notNull().default('running'), // running | completed | failed
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  error: text('error'),
}, (t) => [primaryKey({ columns: [t.worldId, t.tickNo] })]);

export const processedEvents = pgTable('processed_events', {
  consumer: text('consumer').notNull(),
  eventId: text('event_id').notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.consumer, t.eventId] })]);

export const outboxEvents = pgTable('outbox_events', {
  id: id(),
  aggregate: text('aggregate').notNull(),
  aggregateId: uuid('aggregate_id').notNull(),
  eventType: text('event_type').notNull(),
  orgId: uuid('org_id'),
  worldId: uuid('world_id'),
  payload: jsonb('payload').notNull(),
  gameTick: tick('game_tick'),
  createdAt: createdAt(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
}, (t) => [index('ix_outbox_unpublished').on(t.createdAt).where(sql`published_at IS NULL`)]);

// ───────────────────────── Utilities ─────────────────────────

export const utilityConnections = pgTable('utility_connections', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id),
  buildingId: uuid('building_id').notNull().references(() => buildings.id),
  utility: text('utility').notNull(), // power | water
  status: text('status').notNull().default('active'), // active | interrupted
  createdAt: createdAt(),
}, (t) => [uniqueIndex('ux_utility_building').on(t.buildingId, t.utility)]);

export const utilityConsumption = pgTable('utility_consumption', {
  connectionId: uuid('connection_id').notNull().references(() => utilityConnections.id),
  gameTick: tick('game_tick').notNull(),
  requested: qty('requested').notNull(),
  delivered: qty('delivered').notNull(),
}, (t) => [primaryKey({ columns: [t.connectionId, t.gameTick] })]);

// ───────────────────────── Animals ─────────────────────────

export const animalBreeds = pgTable('animal_breeds', {
  id: id(),
  code: text('code').notNull().unique(), // layer_hen
  species: text('species').notNull(),
  nameKey: text('name_key').notNull(),
});

export const animalBatches = pgTable('animal_batches', {
  id: id(),
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  orgId: uuid('org_id').notNull().references(() => organizations.id), // owner (investor)
  hostOrgId: uuid('host_org_id').notNull().references(() => organizations.id), // farm that houses them
  breedId: uuid('breed_id').notNull().references(() => animalBreeds.id),
  buildingId: uuid('building_id').notNull().references(() => buildings.id),
  feedWarehouseId: uuid('feed_warehouse_id').notNull().references(() => warehouses.id),
  outputWarehouseId: uuid('output_warehouse_id').notNull().references(() => warehouses.id),
  headCount: bigint('head_count', { mode: 'bigint' }).notNull(),
  ageTicks: tick('age_ticks').notNull().default(sql`0`),
  healthBp: integer('health_bp').notNull().default(10000),
  hungerBp: integer('hunger_bp').notNull().default(0),
  thirstBp: integer('thirst_bp').notNull().default(0),
  stressBp: integer('stress_bp').notNull().default(0),
  productivityBp: integer('productivity_bp').notNull().default(10000),
  productAccum: qty('product_accum').notNull().default('0'), // fractional output carried to next day
  dayFeedGiven: qty('day_feed_given').notNull().default('0'),
  dayWaterGiven: qty('day_water_given').notNull().default('0'),
  autoFeed: boolean('auto_feed').notNull().default(true),
  purchaseCost: money('purchase_cost').notNull(),
  status: text('status').notNull().default('alive'), // alive | sold | dead
  version: integer('version').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('ix_animal_org').on(t.orgId), index('ix_animal_host').on(t.hostOrgId), index('ix_animal_world').on(t.worldId)]);

export const feedingRecords = pgTable('feeding_records', {
  id: id(),
  batchId: uuid('batch_id').notNull().references(() => animalBatches.id),
  feedKg: qty('feed_kg').notNull(),
  waterL: qty('water_l').notNull(),
  movementId: uuid('movement_id'),
  gameTick: tick('game_tick').notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('ux_feeding_batch_tick').on(t.batchId, t.gameTick)]);

export const animalProductionRecords = pgTable('animal_production_records', {
  id: id(),
  batchId: uuid('batch_id').notNull().references(() => animalBatches.id),
  productId: uuid('product_id').notNull().references(() => products.id),
  quantity: qty('quantity').notNull(),
  movementId: uuid('movement_id'),
  gameDay: bigint('game_day', { mode: 'bigint' }).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('ux_production_batch_day').on(t.batchId, t.gameDay)]);

// ───────────────────────── Market ─────────────────────────

export const marketOrders = pgTable('market_orders', {
  id: id(),
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  orgId: uuid('org_id').notNull().references(() => organizations.id),
  productId: uuid('product_id').notNull().references(() => products.id),
  side: text('side').notNull(), // buy | sell
  type: text('type').notNull(), // limit | market
  limitPrice: money('limit_price'), // tiyin per unit
  quantity: qty('quantity').notNull(),
  filled: qty('filled').notNull().default('0'),
  minQuality: integer('min_quality').notNull().default(0),
  warehouseId: uuid('warehouse_id').notNull().references(() => warehouses.id), // sell: source, buy: destination
  escrowHeld: money('escrow_held').notNull().default(sql`0`),
  status: text('status').notNull().default('open'), // open | partially_filled | filled | cancelled
  version: integer('version').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('ix_order_book').on(t.worldId, t.productId, t.side, t.status, t.limitPrice),
  index('ix_order_org').on(t.orgId),
]);

export const marketTrades = pgTable('market_trades', {
  id: id(),
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  productId: uuid('product_id').notNull().references(() => products.id),
  buyOrderId: uuid('buy_order_id').notNull().references(() => marketOrders.id),
  sellOrderId: uuid('sell_order_id').notNull().references(() => marketOrders.id),
  buyerOrgId: uuid('buyer_org_id').notNull().references(() => organizations.id),
  sellerOrgId: uuid('seller_org_id').notNull().references(() => organizations.id),
  quantity: qty('quantity').notNull(),
  price: money('price').notNull(),
  amount: money('amount').notNull(),
  fee: money('fee').notNull(),
  status: text('status').notNull().default('awaiting_delivery'), // awaiting_delivery | settled | failed
  shipmentId: uuid('shipment_id'),
  gameTick: tick('game_tick').notNull(),
  createdAt: createdAt(),
}, (t) => [index('ix_trade_product').on(t.worldId, t.productId, t.createdAt)]);

export const marketPrices = pgTable('market_prices', {
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  productId: uuid('product_id').notNull().references(() => products.id),
  gameDay: bigint('game_day', { mode: 'bigint' }).notNull(),
  open: money('open').notNull(),
  high: money('high').notNull(),
  low: money('low').notNull(),
  close: money('close').notNull(),
  volume: qty('volume').notNull(),
}, (t) => [primaryKey({ columns: [t.worldId, t.productId, t.gameDay] })]);

// ───────────────────────── Logistics ─────────────────────────

export const vehicles = pgTable('vehicles', {
  id: id(),
  orgId: uuid('org_id').notNull().references(() => organizations.id),
  name: text('name').notNull(),
  capacityKg: qty('capacity_kg').notNull(),
  speedKmTick: numeric('speed_km_tick', { precision: 10, scale: 2 }).notNull(),
  fuelLKm: numeric('fuel_l_km', { precision: 10, scale: 4 }).notNull(),
  refrigerated: boolean('refrigerated').notNull().default(false),
  status: text('status').notNull().default('idle'), // idle | busy | maintenance
});

export const shipments = pgTable('shipments', {
  id: id(),
  worldId: uuid('world_id').notNull().references(() => gameWorlds.id),
  carrierOrgId: uuid('carrier_org_id').notNull().references(() => organizations.id),
  vehicleId: uuid('vehicle_id').references(() => vehicles.id),
  fromWarehouseId: uuid('from_warehouse_id').notNull().references(() => warehouses.id),
  toWarehouseId: uuid('to_warehouse_id').notNull().references(() => warehouses.id),
  distanceKm: numeric('distance_km', { precision: 10, scale: 2 }).notNull(),
  cost: money('cost').notNull(),
  payerOrgId: uuid('payer_org_id').notNull().references(() => organizations.id),
  tradeId: uuid('trade_id'),
  status: text('status').notNull().default('pending'),
  departTick: tick('depart_tick'),
  etaTick: tick('eta_tick'),
  deliveredTick: tick('delivered_tick'),
  version: integer('version').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('ix_shipment_due').on(t.worldId, t.status, t.etaTick)]);

export const shipmentItems = pgTable('shipment_items', {
  id: id(),
  shipmentId: uuid('shipment_id').notNull().references(() => shipments.id),
  productId: uuid('product_id').notNull().references(() => products.id),
  quantity: qty('quantity').notNull(),
  costBasis: money('cost_basis').notNull(),
  quality: integer('quality').notNull(),
  expiresTick: tick('expires_tick'),
  ownerOrgId: uuid('owner_org_id').notNull().references(() => organizations.id), // receiver
});

export const shipmentEvents = pgTable('shipment_events', {
  id: id(),
  shipmentId: uuid('shipment_id').notNull().references(() => shipments.id),
  status: text('status').notNull(),
  gameTick: tick('game_tick').notNull(),
  note: text('note'),
  createdAt: createdAt(),
});

// ───────────────────────── System ─────────────────────────

export const notifications = pgTable('notifications', {
  id: id(),
  userId: uuid('user_id'),
  orgId: uuid('org_id'),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  data: jsonb('data'),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('ix_notif_user').on(t.userId, t.createdAt), index('ix_notif_org').on(t.orgId, t.createdAt)]);

export const auditLogs = pgTable('audit_logs', {
  id: id(),
  actorId: uuid('actor_id'),
  orgId: uuid('org_id'),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  data: jsonb('data'),
  ip: text('ip'),
  createdAt: createdAt(),
}, (t) => [index('ix_audit_created').on(t.createdAt), index('ix_audit_org').on(t.orgId, t.createdAt)]);
