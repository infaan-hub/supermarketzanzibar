-- Load indexes for the remaining hot query paths not covered by the
-- 20261207010000 performance indexes:
--   * low-stock scoped lists/counts (store + quantity, active only)
--   * category lists ordered by name within a store
--   * global sale lists ordered by creation
--   * per-actor audit lookups on the reports page
--   * FIFO unsold-label consumption (sold_at IS NULL, primary first)
-- Idempotent: safe to re-run on every deploy via the additive schema runner.

CREATE INDEX IF NOT EXISTS "supermarketzanzibar_product_store_quantity_active_idx"
  ON "supermarketzanzibar_product" ("supermarket_id", "quantity")
  WHERE "is_active";

CREATE INDEX IF NOT EXISTS "supermarketzanzibar_category_store_name_idx"
  ON "supermarketzanzibar_category" ("supermarket_id", "name");

CREATE INDEX IF NOT EXISTS "supermarketzanzibar_sale_created_at_idx"
  ON "supermarketzanzibar_sale" ("created_at");

CREATE INDEX IF NOT EXISTS "supermarketzanzibar_auditlog_actor_created_idx"
  ON "supermarketzanzibar_auditlog" ("actor_id", "created_at");

CREATE INDEX IF NOT EXISTS "supermarketzanzibar_productbarcode_unsold_fifo_idx"
  ON "supermarketzanzibar_productbarcode" ("product_id", "is_primary" DESC, "created_at")
  WHERE "sold_at" IS NULL;
