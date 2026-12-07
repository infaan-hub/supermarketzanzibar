-- Performance indexes for the hot query paths (scoped product lists,
-- sales/payment ledgers, stock movements, dashboard aggregates, token
-- cleanup). Idempotent: safe to re-run on every deploy.
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_customuser_supermarket_id_role_idx" ON "supermarketzanzibar_customuser" ("supermarket_id", "role");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_product_supermarket_id_is_active_idx" ON "supermarketzanzibar_product" ("supermarket_id", "is_active");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_product_category_id_idx" ON "supermarketzanzibar_product" ("category_id");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_productbarcode_product_id_sold_at_idx" ON "supermarketzanzibar_productbarcode" ("product_id", "sold_at");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_sale_status_created_at_idx" ON "supermarketzanzibar_sale" ("status", "created_at");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_sale_user_id_created_at_idx" ON "supermarketzanzibar_sale" ("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_saleitem_sale_id_idx" ON "supermarketzanzibar_saleitem" ("sale_id");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_saleitem_product_id_idx" ON "supermarketzanzibar_saleitem" ("product_id");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_stockmovement_date_idx" ON "supermarketzanzibar_stockmovement" ("date");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_stockmovement_performed_by_id_date_idx" ON "supermarketzanzibar_stockmovement" ("performed_by_id", "date");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_stockmovement_movement_type_date_idx" ON "supermarketzanzibar_stockmovement" ("movement_type", "date");
CREATE INDEX IF NOT EXISTS "supermarketzanzibar_payment_status_created_at_idx" ON "supermarketzanzibar_payment" ("status", "created_at");
CREATE INDEX IF NOT EXISTS "refresh_token_user_id_idx" ON "refresh_token" ("user_id");
CREATE INDEX IF NOT EXISTS "refresh_token_expires_at_idx" ON "refresh_token" ("expires_at");
