-- Compact per-unit barcodes for small printed labels.
--
-- The original per-unit code embeds the product barcode plus a UUID fragment
-- (for example ZN00000016-00C6CD76-2). That is 20 characters / 244 Code 128
-- modules and cannot be printed reliably on a 30x20mm card. Per-unit labels
-- now use a compact 12-digit code (about 101 modules), which keeps the module
-- width above 0.25mm even on the smaller card.
--
-- `legacy_barcode` preserves the old value so labels printed before this
-- change keep scanning at the POS.

CREATE SEQUENCE IF NOT EXISTS "supermarketzanzibar_unit_barcode_seq"
  AS BIGINT
  START WITH 900000000001
  MINVALUE 900000000001;

ALTER TABLE "supermarketzanzibar_productbarcode"
  ADD COLUMN IF NOT EXISTS "legacy_barcode" VARCHAR(100);

CREATE UNIQUE INDEX IF NOT EXISTS "supermarketzanzibar_productbarcode_legacy_barcode_key"
  ON "supermarketzanzibar_productbarcode" ("legacy_barcode")
  WHERE "legacy_barcode" IS NOT NULL;

DO $$
DECLARE
  rec RECORD;
  compact TEXT;
BEGIN
  FOR rec IN
    SELECT id, barcode
    FROM "supermarketzanzibar_productbarcode"
    WHERE is_primary = false
      AND legacy_barcode IS NULL
      AND length(barcode) > 13
    ORDER BY created_at, id
  LOOP
    LOOP
      compact := nextval('supermarketzanzibar_unit_barcode_seq')::text;
      EXIT WHEN NOT EXISTS (
        SELECT 1
        FROM "supermarketzanzibar_productbarcode"
        WHERE barcode = compact
      ) AND NOT EXISTS (
        SELECT 1
        FROM "supermarketzanzibar_product"
        WHERE barcode = compact
      );
    END LOOP;

    UPDATE "supermarketzanzibar_productbarcode"
    SET legacy_barcode = rec.barcode,
        barcode = compact
    WHERE id = rec.id;
  END LOOP;
END $$;
