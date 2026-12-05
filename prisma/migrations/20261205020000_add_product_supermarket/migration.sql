-- Assign catalogue products to a supermarket.
--
-- `supermarket_id` is nullable: NULL means the product belongs to the shared
-- catalogue and appears for every supermarket. Products created by a
-- supermarket's managers/marketmasters are assigned to that supermarket so
-- admin catalogue, barcode, and dashboard views can be scoped per supermarket.

ALTER TABLE "supermarketzanzibar_product"
    ADD COLUMN IF NOT EXISTS "supermarket_id" BIGINT;

CREATE INDEX IF NOT EXISTS "supermarketzanzibar_product_supermarket_id_idx"
    ON "supermarketzanzibar_product" ("supermarket_id");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'supermarketzanzibar_product_supermarket_id_fkey'
    ) THEN
        ALTER TABLE "supermarketzanzibar_product"
            ADD CONSTRAINT "supermarketzanzibar_product_supermarket_id_fkey"
            FOREIGN KEY ("supermarket_id")
            REFERENCES "supermarketzanzibar_supermarket" ("id")
            ON DELETE SET NULL
            ON UPDATE NO ACTION;
    END IF;
END
$$;
