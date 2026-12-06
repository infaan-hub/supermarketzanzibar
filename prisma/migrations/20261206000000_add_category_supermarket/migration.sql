-- Assign categories to a supermarket.
--
-- `supermarket_id` is nullable: NULL means a platform category shared by
-- every supermarket (legacy taxonomy). Categories created by a
-- supermarket's managers/marketmasters, or by an admin inside that
-- supermarket's management area, are assigned to that supermarket so
-- product categorisation stays individual per supermarket.

ALTER TABLE "supermarketzanzibar_category"
    ADD COLUMN IF NOT EXISTS "supermarket_id" BIGINT;

CREATE INDEX IF NOT EXISTS "supermarketzanzibar_category_supermarket_id_idx"
    ON "supermarketzanzibar_category" ("supermarket_id");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'supermarketzanzibar_category_supermarket_id_fkey'
    ) THEN
        ALTER TABLE "supermarketzanzibar_category"
            ADD CONSTRAINT "supermarketzanzibar_category_supermarket_id_fkey"
            FOREIGN KEY ("supermarket_id")
            REFERENCES "supermarketzanzibar_supermarket" ("id")
            ON DELETE SET NULL
            ON UPDATE NO ACTION;
    END IF;
END
$$;
