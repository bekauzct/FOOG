-- Custom SQL migration file, put your code below! ---- Cho'pon AI — integrity constraints that Prisma cannot express.
-- Applied as a migration right after the Prisma-generated init migration.
-- These are the system's core guarantees: balanced ledger, immutable ledger, no negative stock/money.

-- ───────── Ledger ─────────

-- Cached balance may go negative only for allow_negative accounts (system mint / approved credit).
ALTER TABLE ledger_accounts
  ADD CONSTRAINT ledger_balance_non_negative CHECK (allow_negative OR balance >= 0);

ALTER TABLE ledger_accounts
  ADD CONSTRAINT ledger_account_type_valid CHECK (type IN ('asset','liability','equity','revenue','expense'));

ALTER TABLE ledger_postings
  ADD CONSTRAINT ledger_posting_non_zero CHECK (amount <> 0);

-- Only VSOM exists. No real currency by design (see ARCHITECTURE.md §4.5).
ALTER TABLE currencies ADD CONSTRAINT currency_virtual_only CHECK (code = 'VSOM');

-- Every journal entry must balance (sum of postings per currency = 0), checked at COMMIT.
CREATE OR REPLACE FUNCTION assert_entry_balanced() RETURNS trigger AS $$
DECLARE
  s NUMERIC;
  n INT;
BEGIN
  SELECT COALESCE(SUM(amount),0), COUNT(*) INTO s, n FROM ledger_postings WHERE entry_id = NEW.entry_id;
  IF s <> 0 THEN
    RAISE EXCEPTION 'unbalanced journal entry % (sum=%)', NEW.entry_id, s USING ERRCODE = '23514';
  END IF;
  IF n < 2 THEN
    RAISE EXCEPTION 'journal entry % needs at least 2 postings', NEW.entry_id USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_postings_balanced
  AFTER INSERT ON ledger_postings
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_entry_balanced();

-- Ledger is append-only: no UPDATE/DELETE of postings, no DELETE/UPDATE of entries (admins included).
CREATE OR REPLACE FUNCTION raise_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_postings_immutable BEFORE UPDATE OR DELETE ON ledger_postings
  FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION raise_immutable();

-- Audit log is append-only too.
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION raise_immutable();

-- ───────── Inventory ─────────

ALTER TABLE inventory_batches
  ADD COLUMN available NUMERIC(20,4) GENERATED ALWAYS AS (quantity - reserved) STORED;

ALTER TABLE inventory_batches
  ADD CONSTRAINT batch_qty_non_negative CHECK (quantity >= 0),
  ADD CONSTRAINT batch_reserved_valid CHECK (reserved >= 0 AND reserved <= quantity),
  ADD CONSTRAINT batch_cost_non_negative CHECK (cost_basis >= 0),
  ADD CONSTRAINT batch_quality_range CHECK (quality BETWEEN 0 AND 100);

ALTER TABLE inventory_reservations
  ADD CONSTRAINT reservation_qty_positive CHECK (quantity > 0),
  ADD CONSTRAINT reservation_status_valid CHECK (status IN ('active','consumed','released'));

ALTER TABLE inventory_movements
  ADD CONSTRAINT movement_non_zero CHECK (delta <> 0),
  ADD CONSTRAINT movement_reason_valid CHECK (reason IN
   ('genesis','purchase','trade_in','trade_out','production_in','production_out',
    'animal_product','feed','spoilage','shipment_out','shipment_in','adjustment','reversal'));

CREATE TRIGGER inventory_movements_immutable BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION raise_immutable();

-- FEFO / FIFO lookup
CREATE INDEX ix_batch_fefo ON inventory_batches (org_id, product_id, warehouse_id, expires_tick NULLS LAST, produced_tick)
  WHERE quantity > 0;

-- ───────── Animals ─────────
ALTER TABLE animal_batches
  ADD CONSTRAINT animal_head_count_non_negative CHECK (head_count >= 0),
  ADD CONSTRAINT animal_bp_range CHECK (
    health_bp BETWEEN 0 AND 10000 AND hunger_bp BETWEEN 0 AND 10000 AND thirst_bp BETWEEN 0 AND 10000
    AND stress_bp BETWEEN 0 AND 10000 AND productivity_bp BETWEEN 0 AND 10000);

-- ───────── Market ─────────
ALTER TABLE market_orders
  ADD CONSTRAINT order_side_valid CHECK (side IN ('buy','sell')),
  ADD CONSTRAINT order_type_valid CHECK (type IN ('limit','market')),
  ADD CONSTRAINT order_qty_positive CHECK (quantity > 0),
  ADD CONSTRAINT order_filled_valid CHECK (filled >= 0 AND filled <= quantity),
  ADD CONSTRAINT order_price_positive CHECK (limit_price IS NULL OR limit_price > 0),
  ADD CONSTRAINT order_escrow_non_negative CHECK (escrow_held >= 0);

ALTER TABLE market_trades
  ADD CONSTRAINT trade_no_self CHECK (buyer_org_id <> seller_org_id),
  ADD CONSTRAINT trade_qty_positive CHECK (quantity > 0);

-- ───────── Logistics ─────────
ALTER TABLE shipments
  ADD CONSTRAINT shipment_status_valid CHECK (status IN ('pending','assigned','loading','in_transit','delivered','failed','returned')),
  ADD CONSTRAINT shipment_cost_non_negative CHECK (cost >= 0);
