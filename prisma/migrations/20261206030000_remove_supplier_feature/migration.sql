-- Remove the supplier/procurement feature entirely: supplier-role accounts,
-- the supplier directory, purchase orders, goods receipts, the
-- Product -> Supplier assignment, and the supplier access-window columns.
--
-- Destructive by design (approved full removal). Idempotent and safe on
-- databases where the supplier/procurement tables or columns never existed:
-- every step is guarded with to_regclass / information_schema checks or
-- IF EXISTS. Supplier-role user rows are detached from historical records
-- (sales, payments, stock movements, audit logs, refresh tokens) and then
-- deleted; walk-in sale snapshots and all other store data are untouched.

DO $$
BEGIN
  IF to_regclass('public.supermarketzanzibar_customuser') IS NOT NULL THEN
    IF to_regclass('public.refresh_token') IS NOT NULL THEN
      DELETE FROM "refresh_token" rt
      WHERE rt."user_id" IN (
        SELECT id FROM "supermarketzanzibar_customuser"
        WHERE lower("role") = 'supplier'
      );
    END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'supermarketzanzibar_sale'
        AND column_name = 'user_id'
    ) THEN
      UPDATE "supermarketzanzibar_sale" s
      SET "user_id" = NULL
      WHERE s."user_id" IN (
        SELECT id FROM "supermarketzanzibar_customuser"
        WHERE lower("role") = 'supplier'
      );
    END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'supermarketzanzibar_sale'
        AND column_name = 'assigned_driver_id'
    ) THEN
      UPDATE "supermarketzanzibar_sale" s
      SET "assigned_driver_id" = NULL
      WHERE s."assigned_driver_id" IN (
        SELECT id FROM "supermarketzanzibar_customuser"
        WHERE lower("role") = 'supplier'
      );
    END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'supermarketzanzibar_payment'
        AND column_name = 'confirmed_by_id'
    ) THEN
      UPDATE "supermarketzanzibar_payment" p
      SET "confirmed_by_id" = NULL
      WHERE p."confirmed_by_id" IN (
        SELECT id FROM "supermarketzanzibar_customuser"
        WHERE lower("role") = 'supplier'
      );
    END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'supermarketzanzibar_stockmovement'
        AND column_name = 'performed_by_id'
    ) THEN
      UPDATE "supermarketzanzibar_stockmovement" sm
      SET "performed_by_id" = NULL
      WHERE sm."performed_by_id" IN (
        SELECT id FROM "supermarketzanzibar_customuser"
        WHERE lower("role") = 'supplier'
      );
    END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'supermarketzanzibar_auditlog'
        AND column_name = 'actor_id'
    ) THEN
      UPDATE "supermarketzanzibar_auditlog" a
      SET "actor_id" = NULL
      WHERE a."actor_id" IN (
        SELECT id FROM "supermarketzanzibar_customuser"
        WHERE lower("role") = 'supplier'
      );
    END IF;

    DELETE FROM "supermarketzanzibar_customuser"
    WHERE lower("role") = 'supplier';
  END IF;
END $$;

-- Drop the Product -> Supplier column (and its FK) BEFORE the supplier
-- table: the FK depends on the supplier table, so dropping the table first
-- fails with "other objects depend on it" (2BP01) and would block every
-- later migration in the deploy applier.
DO $$
BEGIN
  IF to_regclass('public.supermarketzanzibar_product') IS NOT NULL THEN
    ALTER TABLE "supermarketzanzibar_product"
      DROP COLUMN IF EXISTS "supplier_id";
  END IF;

  IF to_regclass('public.supermarketzanzibar_customuser') IS NOT NULL THEN
    ALTER TABLE "supermarketzanzibar_customuser"
      DROP COLUMN IF EXISTS "access_window_start";

    ALTER TABLE "supermarketzanzibar_customuser"
      DROP COLUMN IF EXISTS "access_window_end";
  END IF;
END $$;

DROP TABLE IF EXISTS "supermarketzanzibar_goodsreceipt";

DROP TABLE IF EXISTS "supermarketzanzibar_purchaseorderitem";

DROP TABLE IF EXISTS "supermarketzanzibar_purchaseorder";

-- Legacy tables outside the Prisma schema may still hold FKs to the supplier
-- table (e.g. marketplace_order_item.seller_id). Drop those dependent FK
-- constraints (only the constraints, not the tables) so the drop can proceed.
DO $$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.supermarketzanzibar_supplier') IS NOT NULL THEN
    FOR r IN
      SELECT c.conname AS constraint_name, rel.relname AS table_name
      FROM pg_constraint c
      JOIN pg_class rel ON rel.oid = c.conrelid
      WHERE c.contype = 'f'
        AND c.confrelid = 'public.supermarketzanzibar_supplier'::regclass
    LOOP
      EXECUTE format(
        'ALTER TABLE %I DROP CONSTRAINT %I',
        r.table_name,
        r.constraint_name
      );
    END LOOP;
  END IF;
END $$;

DROP TABLE IF EXISTS "supermarketzanzibar_supplier";
