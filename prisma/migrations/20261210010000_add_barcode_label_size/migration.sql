-- Per-product printed barcode card size.
--
-- Existing products default to the larger 40x25mm card, which is the most
-- reliable of the two small sizes for Code 128 labels. Administrators can
-- switch a product to the 30x20mm card from its barcode detail page.

ALTER TABLE "supermarketzanzibar_product"
  ADD COLUMN IF NOT EXISTS "barcode_label_size" VARCHAR(10) NOT NULL DEFAULT '40x25';
