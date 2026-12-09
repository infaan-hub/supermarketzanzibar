-- Row-Level Security (RLS) for the marketplace's store-scoped tables.
--
-- Runtime model:
--   * The app normally connects as the table owner (neondb_owner), which
--     bypasses RLS. Public routes (store chooser, store login metadata,
--     public barcode label PDFs) and auth bootstrap (login/refresh) keep
--     using that owner connection.
--   * Every authenticated API request opens a transaction, switches to the
--     restricted `supermarketzanzibar_rls` role, and sets:
--         app.role            = 'admin' | 'viewer' | 'store' | 'none'
--         app.supermarket_id  = the caller's store (store role only)
--         app.user_id         = the caller's user id
--     The policies below then enforce store isolation at the database layer.
--   * Admin/system roles are explicitly allowed across stores; viewer is
--     read-only across stores (the app never issues viewer tokens).
--
-- The role is NOLOGIN/NOINHERIT/NOBYPASSRLS and only receives DML + sequence
-- privileges. RLS is enabled but deliberately NOT forced, so the owner
-- connection used by public/auth routes continues to work. The restricted
-- role is always subject to the policies.

-- ============================================================================
-- 1. Restricted runtime role
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supermarketzanzibar_rls') THEN
    CREATE ROLE supermarketzanzibar_rls NOLOGIN NOINHERIT;
  END IF;
  ALTER ROLE supermarketzanzibar_rls NOLOGIN NOINHERIT NOBYPASSRLS;
  -- Let the migrating/owner role switch into the restricted role with
  -- SET LOCAL ROLE. (SET ROLE requires membership.)
  EXECUTE format('GRANT supermarketzanzibar_rls TO %I', current_user);
END $$;

GRANT USAGE ON SCHEMA public TO supermarketzanzibar_rls;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO supermarketzanzibar_rls;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO supermarketzanzibar_rls;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO supermarketzanzibar_rls;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO supermarketzanzibar_rls;

-- ============================================================================
-- 2. Context helper functions
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS app_rls;
REVOKE ALL ON SCHEMA app_rls FROM PUBLIC;
GRANT USAGE ON SCHEMA app_rls TO supermarketzanzibar_rls;

CREATE OR REPLACE FUNCTION app_rls.current_role_name()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT current_setting('app.role', true)
$$;

CREATE OR REPLACE FUNCTION app_rls.current_supermarket_id()
RETURNS bigint
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.supermarket_id', true), '')::bigint
$$;

CREATE OR REPLACE FUNCTION app_rls.current_user_id()
RETURNS bigint
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::bigint
$$;

CREATE OR REPLACE FUNCTION app_rls.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(app_rls.current_role_name() IN ('admin', 'system'), false)
$$;

CREATE OR REPLACE FUNCTION app_rls.is_platform_read()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(app_rls.current_role_name() IN ('admin', 'system', 'viewer'), false)
$$;

CREATE OR REPLACE FUNCTION app_rls.is_store()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    app_rls.current_role_name() = 'store'
    AND app_rls.current_supermarket_id() IS NOT NULL,
    false
  )
$$;

CREATE OR REPLACE FUNCTION app_rls.own_store(p_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    app_rls.is_store() AND p_id = app_rls.current_supermarket_id(),
    false
  )
$$;

CREATE OR REPLACE FUNCTION app_rls.own_user(p_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(p_id = app_rls.current_user_id(), false)
$$;

-- Security-definer helpers bypass RLS internally (the function owner has
-- BYPASSRLS), which avoids recursive policy evaluation between sales, sale
-- items and products while still returning only "is this row in the calling
-- store?" booleans.

CREATE OR REPLACE FUNCTION app_rls.user_in_store(p_user_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM supermarketzanzibar_customuser u
      WHERE u.id = p_user_id
        AND u.supermarket_id = app_rls.current_supermarket_id()
    ),
    false
  )
$$;

CREATE OR REPLACE FUNCTION app_rls.product_in_store(p_product_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    p_product_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM supermarketzanzibar_product p
      WHERE p.id = p_product_id
        AND p.supermarket_id = app_rls.current_supermarket_id()
    ),
    false
  )
$$;

CREATE OR REPLACE FUNCTION app_rls.sale_visible(p_sale_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    p_sale_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM supermarketzanzibar_sale s
      WHERE s.id = p_sale_id
        AND (
          app_rls.user_in_store(s.user_id)
          OR EXISTS (
            SELECT 1
            FROM supermarketzanzibar_saleitem si
            JOIN supermarketzanzibar_product p ON p.id = si.product_id
            WHERE si.sale_id = s.id
              AND p.supermarket_id = app_rls.current_supermarket_id()
          )
        )
    ),
    false
  )
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_rls FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_rls TO supermarketzanzibar_rls;

-- ============================================================================
-- 3. Enable RLS for the app's store tables
-- ============================================================================

ALTER TABLE supermarketzanzibar_supermarket ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_supermarket NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_customuser ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_customuser NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_category ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_category NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_product ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_product NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_productbarcode ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_productbarcode NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_sale ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_sale NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_saleitem ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_saleitem NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_stockmovement ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_stockmovement NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_payment ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_payment NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_auditlog ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_auditlog NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_notification ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_notification NO FORCE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_pushsubscription ENABLE ROW LEVEL SECURITY;
ALTER TABLE supermarketzanzibar_pushsubscription NO FORCE ROW LEVEL SECURITY;
ALTER TABLE refresh_token ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_token NO FORCE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- Supermarkets: store staff read/update their own store; admins manage all.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_supermarket;
CREATE POLICY rls_select ON supermarketzanzibar_supermarket
  FOR SELECT TO supermarketzanzibar_rls
  USING (app_rls.is_platform_read() OR app_rls.own_store(id));

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_supermarket;
CREATE POLICY rls_insert ON supermarketzanzibar_supermarket
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (app_rls.is_admin());

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_supermarket;
CREATE POLICY rls_update ON supermarketzanzibar_supermarket
  FOR UPDATE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.own_store(id))
  WITH CHECK (app_rls.is_admin() OR app_rls.own_store(id));

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_supermarket;
CREATE POLICY rls_delete ON supermarketzanzibar_supermarket
  FOR DELETE TO supermarketzanzibar_rls
  USING (app_rls.is_admin());

-- ----------------------------------------------------------------------------
-- Users: own row + own-store staff; managers may manage their own store's
-- manager/marketmaster accounts. Admins manage everyone.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_customuser;
CREATE POLICY rls_select ON supermarketzanzibar_customuser
  FOR SELECT TO supermarketzanzibar_rls
  USING (
    app_rls.is_platform_read()
    OR app_rls.own_user(id)
    OR (app_rls.is_store() AND app_rls.own_store(supermarket_id))
  );

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_customuser;
CREATE POLICY rls_insert ON supermarketzanzibar_customuser
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND app_rls.own_store(supermarket_id)
      AND role IN ('manager', 'marketmaster')
    )
  );

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_customuser;
CREATE POLICY rls_update ON supermarketzanzibar_customuser
  FOR UPDATE TO supermarketzanzibar_rls
  USING (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND (app_rls.own_user(id) OR app_rls.own_store(supermarket_id))
    )
  )
  WITH CHECK (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND app_rls.own_store(supermarket_id)
      AND role IN ('manager', 'marketmaster')
    )
  );

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_customuser;
CREATE POLICY rls_delete ON supermarketzanzibar_customuser
  FOR DELETE TO supermarketzanzibar_rls
  USING (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.own_store(supermarket_id))
  );

-- ----------------------------------------------------------------------------
-- Categories: platform categories (NULL supermarket) are readable by all;
-- store categories are isolated.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_category;
CREATE POLICY rls_select ON supermarketzanzibar_category
  FOR SELECT TO supermarketzanzibar_rls
  USING (
    app_rls.is_platform_read()
    OR supermarket_id IS NULL
    OR app_rls.own_store(supermarket_id)
  );

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_category;
CREATE POLICY rls_insert ON supermarketzanzibar_category
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (app_rls.is_admin() OR app_rls.own_store(supermarket_id));

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_category;
CREATE POLICY rls_update ON supermarketzanzibar_category
  FOR UPDATE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.own_store(supermarket_id))
  WITH CHECK (app_rls.is_admin() OR app_rls.own_store(supermarket_id));

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_category;
CREATE POLICY rls_delete ON supermarketzanzibar_category
  FOR DELETE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.own_store(supermarket_id));

-- ----------------------------------------------------------------------------
-- Products: strictly one store; NULL legacy products stay admin-only.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_product;
CREATE POLICY rls_select ON supermarketzanzibar_product
  FOR SELECT TO supermarketzanzibar_rls
  USING (app_rls.is_platform_read() OR app_rls.own_store(supermarket_id));

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_product;
CREATE POLICY rls_insert ON supermarketzanzibar_product
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (app_rls.is_admin() OR app_rls.own_store(supermarket_id));

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_product;
CREATE POLICY rls_update ON supermarketzanzibar_product
  FOR UPDATE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.own_store(supermarket_id))
  WITH CHECK (app_rls.is_admin() OR app_rls.own_store(supermarket_id));

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_product;
CREATE POLICY rls_delete ON supermarketzanzibar_product
  FOR DELETE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.own_store(supermarket_id));

-- ----------------------------------------------------------------------------
-- Product barcodes: reachable through their product; a sale reference must
-- also be a sale the store can see.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_productbarcode;
CREATE POLICY rls_select ON supermarketzanzibar_productbarcode
  FOR SELECT TO supermarketzanzibar_rls
  USING (
    app_rls.is_platform_read()
    OR (app_rls.is_store() AND app_rls.product_in_store(product_id))
  );

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_productbarcode;
CREATE POLICY rls_insert ON supermarketzanzibar_productbarcode
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND app_rls.product_in_store(product_id)
      AND (sale_id IS NULL OR app_rls.sale_visible(sale_id))
    )
  );

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_productbarcode;
CREATE POLICY rls_update ON supermarketzanzibar_productbarcode
  FOR UPDATE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.product_in_store(product_id))
  WITH CHECK (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND app_rls.product_in_store(product_id)
      AND (sale_id IS NULL OR app_rls.sale_visible(sale_id))
    )
  );

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_productbarcode;
CREATE POLICY rls_delete ON supermarketzanzibar_productbarcode
  FOR DELETE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.product_in_store(product_id));

-- ----------------------------------------------------------------------------
-- Sales: the cashier's store or a sale containing one of the store's
-- products (matches the app's existing sale-access rule).
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_sale;
CREATE POLICY rls_select ON supermarketzanzibar_sale
  FOR SELECT TO supermarketzanzibar_rls
  USING (app_rls.is_platform_read() OR app_rls.sale_visible(id));

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_sale;
CREATE POLICY rls_insert ON supermarketzanzibar_sale
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  );

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_sale;
CREATE POLICY rls_update ON supermarketzanzibar_sale
  FOR UPDATE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.sale_visible(id))
  WITH CHECK (app_rls.is_admin() OR app_rls.sale_visible(id));

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_sale;
CREATE POLICY rls_delete ON supermarketzanzibar_sale
  FOR DELETE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.sale_visible(id));

-- ----------------------------------------------------------------------------
-- Sale items: visible with their sale; inserts must use the store's own
-- products.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_saleitem;
CREATE POLICY rls_select ON supermarketzanzibar_saleitem
  FOR SELECT TO supermarketzanzibar_rls
  USING (app_rls.is_platform_read() OR app_rls.sale_visible(sale_id));

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_saleitem;
CREATE POLICY rls_insert ON supermarketzanzibar_saleitem
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND app_rls.sale_visible(sale_id)
      AND app_rls.product_in_store(product_id)
    )
  );

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_saleitem;
CREATE POLICY rls_update ON supermarketzanzibar_saleitem
  FOR UPDATE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.sale_visible(sale_id))
  WITH CHECK (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND app_rls.sale_visible(sale_id)
      AND app_rls.product_in_store(product_id)
    )
  );

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_saleitem;
CREATE POLICY rls_delete ON supermarketzanzibar_saleitem
  FOR DELETE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.sale_visible(sale_id));

-- ----------------------------------------------------------------------------
-- Payments: reachable through their sale.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_payment;
CREATE POLICY rls_select ON supermarketzanzibar_payment
  FOR SELECT TO supermarketzanzibar_rls
  USING (app_rls.is_platform_read() OR app_rls.sale_visible(sale_id));

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_payment;
CREATE POLICY rls_insert ON supermarketzanzibar_payment
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (app_rls.is_admin() OR app_rls.sale_visible(sale_id));

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_payment;
CREATE POLICY rls_update ON supermarketzanzibar_payment
  FOR UPDATE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.sale_visible(sale_id))
  WITH CHECK (app_rls.is_admin() OR app_rls.sale_visible(sale_id));

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_payment;
CREATE POLICY rls_delete ON supermarketzanzibar_payment
  FOR DELETE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.sale_visible(sale_id));

-- ----------------------------------------------------------------------------
-- Stock movements: the store's products (or an actor in the store).
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_stockmovement;
CREATE POLICY rls_select ON supermarketzanzibar_stockmovement
  FOR SELECT TO supermarketzanzibar_rls
  USING (
    app_rls.is_platform_read()
    OR (
      app_rls.is_store()
      AND (
        app_rls.product_in_store(product_id)
        OR app_rls.user_in_store(performed_by_id)
      )
    )
  );

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_stockmovement;
CREATE POLICY rls_insert ON supermarketzanzibar_stockmovement
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND app_rls.product_in_store(product_id)
      AND (
        performed_by_id IS NULL
        OR performed_by_id = app_rls.current_user_id()
      )
    )
  );

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_stockmovement;
CREATE POLICY rls_update ON supermarketzanzibar_stockmovement
  FOR UPDATE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.product_in_store(product_id))
  WITH CHECK (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND app_rls.product_in_store(product_id)
      AND (
        performed_by_id IS NULL
        OR performed_by_id = app_rls.current_user_id()
      )
    )
  );

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_stockmovement;
CREATE POLICY rls_delete ON supermarketzanzibar_stockmovement
  FOR DELETE TO supermarketzanzibar_rls
  USING (app_rls.is_admin() OR app_rls.product_in_store(product_id));

-- ----------------------------------------------------------------------------
-- Refresh tokens: own user / own-store users.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON refresh_token;
CREATE POLICY rls_select ON refresh_token
  FOR SELECT TO supermarketzanzibar_rls
  USING (
    app_rls.is_platform_read()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  );

DROP POLICY IF EXISTS rls_insert ON refresh_token;
CREATE POLICY rls_insert ON refresh_token
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  );

DROP POLICY IF EXISTS rls_update ON refresh_token;
CREATE POLICY rls_update ON refresh_token
  FOR UPDATE TO supermarketzanzibar_rls
  USING (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  )
  WITH CHECK (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  );

DROP POLICY IF EXISTS rls_delete ON refresh_token;
CREATE POLICY rls_delete ON refresh_token
  FOR DELETE TO supermarketzanzibar_rls
  USING (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  );

-- ----------------------------------------------------------------------------
-- Audit logs: actors in the store may create/read their own entries; only
-- admins may modify/delete.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_auditlog;
CREATE POLICY rls_select ON supermarketzanzibar_auditlog
  FOR SELECT TO supermarketzanzibar_rls
  USING (
    app_rls.is_platform_read()
    OR (app_rls.is_store() AND app_rls.user_in_store(actor_id))
  );

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_auditlog;
CREATE POLICY rls_insert ON supermarketzanzibar_auditlog
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (
    app_rls.is_admin()
    OR (app_rls.is_store() AND actor_id = app_rls.current_user_id())
  );

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_auditlog;
CREATE POLICY rls_update ON supermarketzanzibar_auditlog
  FOR UPDATE TO supermarketzanzibar_rls
  USING (app_rls.is_admin())
  WITH CHECK (app_rls.is_admin());

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_auditlog;
CREATE POLICY rls_delete ON supermarketzanzibar_auditlog
  FOR DELETE TO supermarketzanzibar_rls
  USING (app_rls.is_admin());

-- ----------------------------------------------------------------------------
-- Notifications: each user sees their own inbox; store-side senders may
-- notify colleagues in the same store. Cross-store admin notifications are
-- sent through the owner connection (see lib/rls.ts runUnrestricted).
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_notification;
CREATE POLICY rls_select ON supermarketzanzibar_notification
  FOR SELECT TO supermarketzanzibar_rls
  USING (
    app_rls.is_platform_read()
    OR (
      app_rls.is_store()
      AND recipient_id = app_rls.current_user_id()
    )
  );

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_notification;
CREATE POLICY rls_insert ON supermarketzanzibar_notification
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.user_in_store(recipient_id))
  );

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_notification;
CREATE POLICY rls_update ON supermarketzanzibar_notification
  FOR UPDATE TO supermarketzanzibar_rls
  USING (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND recipient_id = app_rls.current_user_id()
    )
  )
  WITH CHECK (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND recipient_id = app_rls.current_user_id()
    )
  );

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_notification;
CREATE POLICY rls_delete ON supermarketzanzibar_notification
  FOR DELETE TO supermarketzanzibar_rls
  USING (
    app_rls.is_admin()
    OR (
      app_rls.is_store()
      AND recipient_id = app_rls.current_user_id()
    )
  );

-- ----------------------------------------------------------------------------
-- Push subscriptions: own user / own-store users (so store-side notification
-- fan-out can deliver to colleagues' devices).
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_pushsubscription;
CREATE POLICY rls_select ON supermarketzanzibar_pushsubscription
  FOR SELECT TO supermarketzanzibar_rls
  USING (
    app_rls.is_platform_read()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  );

DROP POLICY IF EXISTS rls_insert ON supermarketzanzibar_pushsubscription;
CREATE POLICY rls_insert ON supermarketzanzibar_pushsubscription
  FOR INSERT TO supermarketzanzibar_rls
  WITH CHECK (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  );

DROP POLICY IF EXISTS rls_update ON supermarketzanzibar_pushsubscription;
CREATE POLICY rls_update ON supermarketzanzibar_pushsubscription
  FOR UPDATE TO supermarketzanzibar_rls
  USING (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  )
  WITH CHECK (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  );

DROP POLICY IF EXISTS rls_delete ON supermarketzanzibar_pushsubscription;
CREATE POLICY rls_delete ON supermarketzanzibar_pushsubscription
  FOR DELETE TO supermarketzanzibar_rls
  USING (
    app_rls.is_admin()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
  );
