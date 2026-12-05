-- Mark individual stock-unit barcodes as sold.
--
-- A sold label keeps its history (sale_id) but disappears from the barcode
-- viewer and label exports. The primary product barcode remains available so
-- the product can still be scanned and printed.

ALTER TABLE "supermarketzanzibar_productbarcode"
    ADD COLUMN IF NOT EXISTS "sold_at" TIMESTAMPTZ(6);

ALTER TABLE "supermarketzanzibar_productbarcode"
    ADD COLUMN IF NOT EXISTS "sale_id" BIGINT;

CREATE INDEX IF NOT EXISTS "supermarketzanzibar_productbarcode_sale_id_idx"
    ON "supermarketzanzibar_productbarcode" ("sale_id");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'supermarketzanzibar_productbarcode_sale_id_fkey'
    ) THEN
        ALTER TABLE "supermarketzanzibar_productbarcode"
            ADD CONSTRAINT "supermarketzanzibar_productbarcode_sale_id_fkey"
            FOREIGN KEY ("sale_id")
            REFERENCES "supermarketzanzibar_sale" ("id")
            ON DELETE SET NULL
            ON UPDATE NO ACTION;
    END IF;
END
$$;
