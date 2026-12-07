# Cho‘pon AI — DATABASE.md

> Holat: Phase 0 — tasdiqlash uchun taklif. Master-prompt 3, 4, 9-bandlar: to‘liq ERD, database schema, migration strategiyasi.

---

## 1. Umumiy qoidalar (barcha jadvallar uchun)

| Qoida | Qanday |
|---|---|
| Primary key | `id UUID DEFAULT gen_random_uuid()` (v7 ilova tomonida, vaqt bo‘yicha tartiblanadi) |
| Vaqt | `created_at`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`; o‘yin vaqti alohida `game_tick BIGINT` |
| Ownership scope | biznes ma’lumoti bor har jadvalda `organization_id UUID NOT NULL` + indeks |
| Versiya | o‘zgaruvchan «issiq» qatorlarda (`wallets`, `inventory_batches`, `market_orders`, `production_jobs`) `version INT` — optimistic lock |
| Pul | `BIGINT`, birligi **tiyin** (1 VSOM = 100 tiyin). Float hech qayerda yo‘q |
| Miqdor | `NUMERIC(20,4)` + `unit_id`. Hayvon soni kabi butun narsalar `BIGINT` |
| Foiz/koeffitsiyent | `NUMERIC(9,6)` yoki basis point `INT` (1 bp = 0,01%) |
| Enum | Postgres `ENUM` emas, `TEXT` + `CHECK` (migratsiyada qiymat qo‘shish oson) |
| O‘chirish | biznes obyektlari soft delete (`archived_at`). Moliyaviy va harakat jadvallari **hech qachon** o‘chirilmaydi |
| Nom | `snake_case`, jadval ko‘plikda, Prisma’da `@@map` |

---

## 2. ERD

To‘liq ERD 100+ jadvaldan iborat, bitta diagrammada o‘qib bo‘lmaydi. Shuning uchun domenlar bo‘yicha bo‘lingan. Domenlararo bog‘lanishlar har diagrammada kulrang «tashqi» jadval sifatida ko‘rsatilgan.

### 2.1. Identity va tashkilot

```mermaid
erDiagram
  users ||--o| user_profiles : has
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : has
  permissions ||--o{ role_permissions : in
  users ||--o{ sessions : opens
  users ||--o{ organization_members : joins
  organizations ||--o{ organization_members : has
  organizations ||--o{ businesses : owns
  business_types ||--o{ businesses : typed
  businesses ||--o{ business_assets : has
  locations ||--o{ businesses : hosts
  locations ||--o{ land_plots : contains
  land_plots ||--o{ buildings : holds
  organizations ||--o{ land_plots : owns

  users {
    uuid id PK
    bigint telegram_id UK
    text phone UK
    text status
    timestamptz created_at
  }
  sessions {
    uuid id PK
    uuid user_id FK
    text refresh_hash UK
    uuid family_id
    timestamptz expires_at
    timestamptz revoked_at
  }
  organizations {
    uuid id PK
    text name
    text kind "player|npc|system"
    uuid world_id FK
  }
  organization_members {
    uuid org_id FK
    uuid user_id FK
    text member_role
  }
  businesses {
    uuid id PK
    uuid org_id FK
    text business_type FK
    uuid location_id FK
    text status
  }
  locations {
    uuid id PK
    uuid world_id FK
    text region
    numeric lat
    numeric lng
  }
  land_plots {
    uuid id PK
    uuid org_id FK
    numeric area_ha
    text soil_type
    text status
  }
  buildings {
    uuid id PK
    uuid plot_id FK
    uuid business_id FK
    text building_type
    int capacity
    text status
  }
```

### 2.2. Ledger (moliya yadrosi)

```mermaid
erDiagram
  currencies ||--o{ ledger_accounts : denominates
  organizations ||--o{ ledger_accounts : owns
  ledger_accounts ||--o| wallets : "user-facing view"
  journal_entries ||--|{ ledger_postings : "2+ postings"
  ledger_accounts ||--o{ ledger_postings : affected
  journal_entries ||--o| journal_entries : "reversal_of"
  invoices ||--o{ payments : settled_by
  payments ||--|| journal_entries : posts
  escrow_accounts ||--|| ledger_accounts : backed_by

  ledger_accounts {
    uuid id PK
    uuid org_id FK "NULL=system"
    text code
    text type "asset|liability|equity|revenue|expense"
    text currency FK
    bigint balance
    int version
    bool allow_negative
  }
  journal_entries {
    uuid id PK
    text tx_type
    text reference_type
    uuid reference_id
    text idempotency_key UK
    bigint game_tick
    text status
    uuid reversal_of FK
    timestamptz created_at
  }
  ledger_postings {
    uuid id PK
    uuid entry_id FK
    uuid account_id FK
    bigint amount "+debit / -credit"
    text currency
  }
  wallets {
    uuid id PK
    uuid org_id FK
    uuid cash_account_id FK
  }
```

Master-promptdagi tranzaksiya maydonlari bilan moslik: *Unique ID* = `journal_entries.id`; *Debit/Credit account* = `ledger_postings` (musbat/manfiy); *Amount, Currency* = posting; *Transaction type* = `tx_type`; *Reference ID* = `reference_type + reference_id`; *Idempotency key*, *Timestamp*, *Status* = `journal_entries`.

### 2.3. Katalog, inventory, ishlab chiqarish

```mermaid
erDiagram
  product_categories ||--o{ products : groups
  measurement_units ||--o{ products : "base unit"
  products ||--o{ inventory_batches : stocked_as
  warehouses ||--o{ inventory_batches : stores
  inventory_batches ||--o{ inventory_movements : moved
  inventory_batches ||--o{ inventory_reservations : reserved
  inventory_batches ||--o{ inventory_adjustments : adjusted
  products ||--o{ recipes : "primary output"
  recipes ||--|{ recipe_inputs : needs
  recipes ||--|{ recipe_outputs : yields
  factories ||--o{ production_lines : has
  production_lines ||--o{ production_jobs : runs
  recipes ||--o{ production_jobs : follows
  production_jobs ||--o{ production_job_costs : costs
  production_jobs ||--o{ inventory_reservations : holds
  equipment ||--o{ maintenance_records : serviced
  production_lines ||--o{ equipment : uses

  products {
    uuid id PK
    text sku UK
    text name_key
    uuid category_id FK
    uuid unit_id FK
    int shelf_life_ticks
    bool perishable
    text storage_class "dry|cold|frozen|liquid|fuel|live"
  }
  warehouses {
    uuid id PK
    uuid org_id FK
    uuid building_id FK
    text warehouse_type
    numeric capacity
    text storage_class
  }
  inventory_batches {
    uuid id PK
    uuid org_id FK
    uuid warehouse_id FK
    uuid product_id FK
    numeric quantity
    numeric reserved
    numeric available "generated"
    int quality
    bigint cost_basis
    bigint produced_tick
    bigint expires_tick
    int version
  }
  inventory_movements {
    uuid id PK
    uuid batch_id FK
    numeric delta
    text reason
    text source_type
    uuid source_id
    bigint game_tick
  }
  inventory_reservations {
    uuid id PK
    uuid batch_id FK
    numeric quantity
    text holder_type
    uuid holder_id
    text status
    bigint expires_tick
  }
  recipes {
    uuid id PK
    text code
    int version
    uuid factory_type
    int duration_ticks
    numeric kwh
    numeric water_m3
    numeric gas_m3
    int workers
    int min_quality
    numeric capacity
    bool active
  }
  recipe_inputs {
    uuid recipe_id FK
    uuid product_id FK
    numeric qty
  }
  recipe_outputs {
    uuid recipe_id FK
    uuid product_id FK
    numeric qty
    text kind "main|byproduct|waste"
  }
  production_jobs {
    uuid id PK
    uuid org_id FK
    uuid line_id FK
    uuid recipe_id FK
    int recipe_version
    numeric batches
    text status
    bigint start_tick
    bigint eta_tick
    int version
  }
  production_job_costs {
    uuid job_id FK
    text cost_type
    bigint amount
  }
  equipment {
    uuid id PK
    uuid org_id FK
    uuid product_id FK
    int condition_bp
    bigint purchase_cost
    bigint book_value
    bigint last_service_tick
  }
```

### 2.4. Hayvonlar va dehqonchilik

```mermaid
erDiagram
  animal_species ||--o{ animal_breeds : has
  animal_breeds ||--o{ animals : of
  animal_breeds ||--o{ animal_batches : of
  buildings ||--o{ animal_batches : houses
  animal_batches ||--o{ animals : "optional individuals"
  animal_batches ||--o{ feeding_records : fed
  animal_batches ||--o{ animal_health_records : health
  animal_batches ||--o{ vaccination_records : vaccinated
  animal_batches ||--o{ animal_production_records : produces
  crop_types ||--o{ seeds : variety
  land_plots ||--o{ fields : split
  fields ||--o{ planting_cycles : cycles
  seeds ||--o{ planting_cycles : sown
  planting_cycles ||--o{ irrigation_records : watered
  planting_cycles ||--o{ harvests : yields

  animal_batches {
    uuid id PK
    uuid org_id FK
    uuid breed_id FK
    uuid building_id FK
    bigint head_count
    int age_ticks
    numeric avg_weight_kg
    int health_bp
    int hunger_bp
    int thirst_bp
    int stress_bp
    int productivity_bp
    text repro_status
    bigint purchase_cost
    int version
  }
  animals {
    uuid id PK
    uuid batch_id FK
    text tag UK
    text sex
    int age_ticks
    numeric weight_kg
    int health_bp
    text disease_status
  }
  feeding_records {
    uuid id PK
    uuid batch_id FK
    uuid inventory_movement_id FK
    numeric feed_kg
    numeric water_l
    bigint game_tick
  }
  animal_production_records {
    uuid id PK
    uuid batch_id FK
    uuid product_id FK
    numeric qty
    uuid inventory_movement_id FK
    bigint game_tick
  }
  planting_cycles {
    uuid id PK
    uuid field_id FK
    uuid seed_id FK
    text stage
    int growth_bp
    bigint planted_tick
    bigint expected_harvest_tick
    int disease_risk_bp
  }
  harvests {
    uuid id PK
    uuid cycle_id FK
    uuid product_id FK
    numeric qty
    int quality
    uuid inventory_movement_id FK
  }
```

**Individual va batch:** asosiy birlik — `animal_batches` (100 000 tovuq = 1 qator). Sigir yoki naslli qo‘chqor kabi qimmat hayvonlar uchun ixtiyoriy `animals` qatorlari. Tick batch darajasida hisoblaydi — 1 million hayvonda ham tez ishlaydi.

### 2.5. Bozor, logistika, investitsiya

```mermaid
erDiagram
  market_listings ||--o{ market_orders : "direct buy"
  market_orders ||--o{ market_trades : "buy side"
  market_orders ||--o{ market_trades : "sell side"
  market_trades ||--|| journal_entries : settles
  market_trades ||--o| shipments : delivered_by
  auctions ||--o{ auction_bids : receives
  supply_contracts ||--o{ shipments : schedules
  products ||--o{ market_prices : priced
  vehicles ||--o{ shipments : carries
  drivers ||--o{ shipments : drives
  shipments ||--|{ shipment_items : contains
  shipments ||--o{ shipment_events : tracked
  delivery_routes ||--o{ shipments : follows
  investment_assets ||--o{ investment_holdings : owned_as
  investment_assets ||--o{ asset_valuations : valued
  investment_holdings ||--o{ ownership_records : history

  market_orders {
    uuid id PK
    uuid org_id FK
    uuid product_id FK
    text side "buy|sell"
    text type "limit|market"
    bigint limit_price
    numeric qty
    numeric filled
    int min_quality
    uuid escrow_entry_id FK
    uuid reservation_id FK
    text status
    int version
  }
  market_trades {
    uuid id PK
    uuid buy_order_id FK
    uuid sell_order_id FK
    numeric qty
    bigint price
    bigint fee
    bigint game_tick
  }
  market_prices {
    uuid product_id FK
    bigint game_day
    bigint open
    bigint high
    bigint low
    bigint close
    numeric volume
  }
  shipments {
    uuid id PK
    uuid from_warehouse FK
    uuid to_warehouse FK
    uuid vehicle_id FK
    uuid driver_id FK
    numeric distance_km
    bigint cost
    text status
    bigint depart_tick
    bigint eta_tick
    numeric temp_c
  }
  investment_assets {
    uuid id PK
    text asset_type "animal_batch|business"
    uuid ref_id
    bigint total_units
  }
  investment_holdings {
    uuid asset_id FK
    uuid org_id FK
    bigint units
    bigint cost_basis
  }
```

### 2.6. Kommunal xizmatlar, ishchilar, qurilish, simulyatsiya, tizim

```mermaid
erDiagram
  utility_providers ||--o{ utility_networks : operates
  utility_networks ||--o{ utility_connections : serves
  businesses ||--o{ utility_connections : connected
  utility_connections ||--|| utility_meters : metered
  utility_meters ||--o{ utility_consumption : reads
  utility_tariffs ||--o{ utility_bills : prices
  utility_connections ||--o{ utility_bills : billed
  professions ||--o{ workers : skilled
  workers ||--o{ employment_contracts : signs
  businesses ||--o{ job_listings : posts
  employment_contracts ||--o{ work_shifts : works
  employment_contracts ||--o{ payroll_records : paid
  construction_projects ||--|{ construction_requirements : needs
  construction_projects ||--o{ construction_progress : advances
  game_worlds ||--|| game_clock : ticks
  game_worlds ||--o{ simulation_ticks : runs
  simulation_ticks ||--o{ simulation_events : emits
  game_worlds ||--o{ weather_records : weather
  game_worlds ||--o{ economy_snapshots : snapshots

  utility_networks {
    uuid id PK
    text utility "power|water|gas"
    numeric capacity_per_tick
    numeric used_this_tick
  }
  utility_consumption {
    uuid meter_id FK
    bigint game_tick
    numeric requested
    numeric delivered
  }
  workers {
    uuid id PK
    uuid user_id FK "NULL=NPC"
    uuid profession_id FK
    int skill_bp
    int experience
    int fatigue_bp
    bigint wage_per_tick
  }
  simulation_ticks {
    uuid world_id FK
    bigint tick_no
    text status
    timestamptz started_at
    timestamptz finished_at
  }
  game_clock {
    uuid world_id PK
    bigint current_tick
    int ticks_per_game_day
    int real_seconds_per_tick
    text season
    bool paused
  }
```

Kompozit primary key’lar (diagrammada ko‘rsatilmagan): `organization_members (org_id, user_id)`, `utility_consumption (meter_id, game_tick)`, `simulation_ticks (world_id, tick_no)`, `recipe_inputs (recipe_id, product_id)`, `market_prices (product_id, game_day)`.

Tizim jadvallari (ERDsiz, mustaqil): `notifications`, `audit_logs`, `system_settings`, `feature_flags`, `error_logs`, `outbox_events`, `processed_events`, `idempotency_keys`, `economy_config_versions`, `scheduled_jobs`, `market_flags`.

---

## 3. Muhim schema qismlari (SQL)

Prisma schema’ga qo‘shimcha ravishda migratsiyada raw SQL bilan yoziladigan qismlar. Bular tizimning eng muhim kafolatlari.

### 3.1. Ledger: balans va o‘zgarmaslik

```sql
-- Har bir journal entry muvozanatda bo‘lishi kerak (debit = kredit)
CREATE CONSTRAINT TRIGGER journal_balanced
AFTER INSERT ON ledger_postings
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION assert_entry_balanced();
-- assert_entry_balanced(): SUM(amount) WHERE entry_id = NEW.entry_id GROUP BY currency = 0, aks holda RAISE

-- Ledger o‘zgarmas: UPDATE va DELETE hamma uchun taqiqlangan (admin ham)
CREATE TRIGGER ledger_postings_immutable
BEFORE UPDATE OR DELETE ON ledger_postings
FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER journal_entries_immutable
BEFORE DELETE ON journal_entries
FOR EACH ROW EXECUTE FUNCTION raise_immutable();
-- journal_entries.status faqat pending -> posted o‘tishi mumkin (trigger tekshiradi)

-- Manfiy balans faqat tasdiqlangan kredit hisoblari va tizim hisoblarida
ALTER TABLE ledger_accounts ADD CONSTRAINT balance_non_negative
  CHECK (allow_negative OR balance >= 0);

-- Idempotentlik
CREATE UNIQUE INDEX ux_journal_idem ON journal_entries (idempotency_key);
```

`ledger_accounts.balance` — denormalizatsiya qilingan kesh, posting bilan **bitta transaction** ichida yangilanadi. Kunlik reconciliation job `balance = SUM(postings)` ni tekshiradi; farq bo‘lsa alert.

### 3.2. Inventory: yo‘q narsani sotib bo‘lmaydi

```sql
ALTER TABLE inventory_batches
  ADD COLUMN available NUMERIC(20,4) GENERATED ALWAYS AS (quantity - reserved) STORED,
  ADD CONSTRAINT qty_non_negative CHECK (quantity >= 0),
  ADD CONSTRAINT reserved_valid  CHECK (reserved >= 0 AND reserved <= quantity);

-- Har bir kirim/chiqim manbaga ega
ALTER TABLE inventory_movements
  ADD CONSTRAINT reason_valid CHECK (reason IN
   ('genesis','purchase','trade_in','trade_out','production_in','production_out',
    'harvest','animal_product','feed','spoilage','shipment_out','shipment_in',
    'construction_use','adjustment','reversal'));

-- FIFO / FEFO uchun
CREATE INDEX ix_batch_fefo ON inventory_batches (org_id, product_id, warehouse_id, expires_tick NULLS LAST, produced_tick)
  WHERE quantity > 0;
```

`genesis` — mahsulot dunyoga «yo‘qdan» kirishining **yagona** yo‘li va faqat `system` tashkilotlari (NPC yetkazib beruvchi, boshlang‘ich seed) uchun ruxsat etilgan. Har bir genesis ledger’da ham mos yozuvga ega. Shunday qilib «mahsulot emissiyasi» ham pul emissiyasi kabi kuzatiladi.

### 3.3. Outbox

```sql
CREATE TABLE outbox_events (
  id           UUID PRIMARY KEY,
  aggregate    TEXT NOT NULL,
  aggregate_id UUID NOT NULL,
  event_type   TEXT NOT NULL,
  payload      JSONB NOT NULL,
  game_tick    BIGINT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);
CREATE INDEX ix_outbox_unpublished ON outbox_events (created_at) WHERE published_at IS NULL;

CREATE TABLE processed_events (
  consumer   TEXT NOT NULL,
  event_id   UUID NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer, event_id)
);
```

---

## 4. Migratsiya strategiyasi

### 4.1. Mavjud holat

Cho‘pon uchun mavjud database yo‘q. Shuning uchun «mavjud ma’lumotni o‘chirmaslik» talabi birinchi kundan qoidaga aylanadi, lekin hozir ko‘chiriladigan narsa yo‘q. foog DB’siga **tegilmaydi**.

### 4.2. Qoidalar

1. **Faqat oldinga.** `prisma migrate deploy` + qo‘lda yozilgan SQL. Productionda `migrate dev`, `db push`, `migrate reset` taqiqlangan (CI tekshiradi).
2. **Expand → migrate → contract.** Ustun nomini o‘zgartirish = yangi ustun qo‘shish → ikkalasiga yozish → backfill → o‘qishni ko‘chirish → eski ustunni keyingi relizda o‘chirish.
3. **Destructive o‘zgarish** (`DROP`, `ALTER TYPE` toraytirish, `NOT NULL` qo‘shish katta jadvalga) — alohida migratsiya fayli, nomida `__destructive`, PR’da qo‘lda tasdiq va undan oldin backup snapshot. CI bunday faylni label’siz o‘tkazmaydi.
4. **Katta jadval indekslari** `CREATE INDEX CONCURRENTLY` (alohida, transaction’siz migratsiyada).
5. **Seed va real ma’lumot ajratilgan.** Seed ikki xil:
   - `seed:reference` — katalog, birliklar, turlar, retseptlar, config v1. Productionda ham ishlaydi, idempotent (`upsert` by code).
   - `seed:demo` — demo foydalanuvchi va bizneslar. Faqat `NODE_ENV != production`, alohida `demo` world ichida. Real dunyoga hech qachon tushmaydi.
6. Har relizdan oldin staging’da productionning anonimlashtirilgan nusxasida migratsiya sinovi (Phase 10 dan).

### 4.3. Kelajakda microservice’ga ajratish

Har bir modul o‘z jadvallariga ega va boshqa modul jadvaliga JOIN qilmaydi (o‘qish uchun analytics read-model bundan mustasno). Shuning uchun modulni alohida DB’ga ko‘chirish: jadvallarni boshqa schema’ga → boshqa DB’ga ko‘chirish, service chaqiruvlarni HTTP/gRPC ga, eventlarni outbox orqali Kafka/NATS ga almashtirish.
