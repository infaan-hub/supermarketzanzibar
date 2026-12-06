-- Remove dead demo/test product rows (early manual test data).
--
-- Targets the known dummy products by their system barcodes and names
-- ("Cardibury Dairy milk", "Galaxy", "Sneakers…"). Deletes are FK-safe:
-- barcode labels and stock movements are removed first (they cascade from
-- Product anyway), and a product is only deleted when no sale items or
-- purchase-order items reference it, so real sales history is never wiped.
-- Idempotent: re-running matches nothing.

DELETE FROM "supermarketzanzibar_productbarcode"
WHERE "product_id" IN (
    SELECT "id" FROM "supermarketzanzibar_product"
    WHERE "barcode" IN ('ZN00000006', 'ZN00000007')
       OR lower("name") LIKE '%cardibury%'
       OR lower("name") = 'galaxy'
       OR lower("name") LIKE 'sneakers%'
);

DELETE FROM "supermarketzanzibar_stockmovement"
WHERE "product_id" IN (
    SELECT "id" FROM "supermarketzanzibar_product"
    WHERE "barcode" IN ('ZN00000006', 'ZN00000007')
       OR lower("name") LIKE '%cardibury%'
       OR lower("name") = 'galaxy'
       OR lower("name") LIKE 'sneakers%'
);

DELETE FROM "supermarketzanzibar_product" AS p
WHERE (
        p."barcode" IN ('ZN00000006', 'ZN00000007')
        OR lower(p."name") LIKE '%cardibury%'
        OR lower(p."name") = 'galaxy'
        OR lower(p."name") LIKE 'sneakers%'
      )
  AND NOT EXISTS (
        SELECT 1 FROM "supermarketzanzibar_saleitem" si
        WHERE si."product_id" = p."id"
      )
  AND NOT EXISTS (
        SELECT 1 FROM "supermarketzanzibar_purchaseorderitem" poi
        WHERE poi."product_id" = p."id"
      );
