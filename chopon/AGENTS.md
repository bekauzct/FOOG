# Cho'pon AI — team rules for coding agents

Read `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/ECONOMY.md`, `docs/API.md` before writing code.

## Layout

```
chopon/
  apps/api/                NestJS API + worker (one codebase, two entrypoints: src/main.ts, src/worker.ts)
    src/db/schema.ts       SHARED Drizzle schema — owned by the lead. Do NOT edit. Need a change? Write it in your final report.
    drizzle/               SHARED migrations (0001_constraints.sql = raw SQL guarantees). Lead-owned.
    src/common/            SHARED helpers & contracts (lead-owned): db (DbService, Tx), errors, money, outbox, auth contract
    src/modules/<name>/    one folder per domain module — you only write inside the module(s) you were assigned
    test/                  shared test helpers (test/helpers/*.ts may be added by anyone, unique filenames)
  apps/web/                Next.js frontend
  docs/
```

## Contracts (code against these, never against another module's internals)

- `src/modules/ledger/ledger.contract.ts` — `LedgerApi` (`LEDGER_API` token)
- `src/modules/inventory/inventory.contract.ts` — `InventoryApi`, `CatalogApi`
- `src/modules/config/economy-config.ts` — `ConfigApi`, `ECONOMY_CONFIG_V1`
- `src/common/auth/auth.contract.ts` — guards/decorators, `AuthUser`, `OrgContext`
- `src/common/events/outbox.ts` — `emit(tx, event)`
- `src/common/sim/tick-stage.ts` — `TickStage`, `TickContext`, registry (clock module implements the registry)
- Guards: `src/modules/identity/guards.ts` exports `AuthGuard`, `OrgGuard`, `AdminGuard` (identity agent builds it; until it exists, test controllers by overriding guards in Nest TestingModule)
- Seed: `src/db/seed.ts` exports `seedWorld(db, worldCode)` → typed ids of NPC orgs, warehouses, products (inventory agent builds it)
- DI tokens: provide `{ provide: LEDGER_API, useExisting: LedgerService }` etc. and export them from your Nest module. `DbModule` (global) provides `DbService`.

## Non-negotiables

1. Money = `bigint` tiyin. Quantities = `Decimal` from `src/common/money.ts` (decimal.js); DB numeric comes back as string — wrap with `D()`, write with `qstr()`. **No JS `number` for persisted math, no floats.**
2. ORM is **Drizzle** (Prisma engines can't be downloaded here). Every money or inventory change runs inside one `dbService.tx(async tx => …)` and goes through `LedgerApi.post` / `InventoryApi.*`. Never write `ledger_*` or `inventory_*` tables directly from other modules.
3. Lock rows you will update: `tx.select().from(t).where(...).for('update')` or `tx.execute(sql`... FOR UPDATE`)` (sort ids to avoid deadlocks). Use `version` for optimistic checks where noted.
4. Idempotency: money/asset POST endpoints use `@Idempotent()`; internal operations pass a deterministic `idempotencyKey` (e.g. `tick:${worldId}:${tick}:feed:${batchId}`).
5. Client never sends prices, balances, costs or productivity. Server computes them from config/order book.
6. Emit domain events with `emit(tx, …)` in the same transaction.
7. Economic numbers come from `ConfigApi`, never hardcoded.
8. Errors: throw `AppError`/`Errors.*` from `src/common/errors.ts`.
9. Tests: vitest. Integration tests hit the real Postgres test DB (`TEST_DATABASE_URL`, default `postgresql://chopon:chopon@127.0.0.1:5432/chopon_test`). Use `test/helpers/db.ts` (`resetDb()`) — truncates all tables.
10. Comments and identifiers in English; user-facing messages in Uzbek (Latin).
11. Each agent has its OWN test DB (given in your task) — always run tests as `TEST_DATABASE_URL=<yours> npx vitest run <files>`. Never reset another DB. Run tests with `cd apps/api && npx vitest run <your files>`. Do not commit or push — the lead does that.

## Environment (already running)

- PostgreSQL 16 on 127.0.0.1:5432 — dbs `chopon` (dev) and `chopon_test`, user/pass `chopon/chopon`. Migrations already applied to both.
- Redis on 127.0.0.1:6380.
- Dependencies installed at `chopon/node_modules` (npm workspace). Add a dependency only with `npm i -w @chopon/api <pkg>` and mention it in your report.
- Other agents work in parallel in other module folders. Never edit files outside your assignment; never `git` anything.
