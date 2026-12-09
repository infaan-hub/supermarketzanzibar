-- Fix RLS SELECT policies for INSERT ... RETURNING (Prisma create()).
--
-- Postgres applies the SELECT policy to rows returned by INSERT ... RETURNING.
-- The sale SELECT policy delegated to app_rls.sale_visible(id), which scans
-- the sale table for the new row; a row inserted by the current command is
-- not visible to that scan, so every store-staff sale insert failed with
-- 42501 ("new row violates row-level security policy") even though the
-- INSERT policy itself passed. The added clause mirrors sale_visible's
-- first branch (cashier in the caller's store) using only the row's own
-- user_id column via the security-definer helper, which reads the
-- pre-existing user row and therefore works for returning rows.
--
-- The same trap applies to notifications: a store user notifying a
-- colleague could not satisfy the recipient-only SELECT policy on the
-- RETURNING row, which aborted the surrounding transaction. Widen SELECT
-- to same-store recipients (the API still scopes inbox reads to the
-- recipient; this only lets the sender's RETURNING row pass).

DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_sale;
CREATE POLICY rls_select ON supermarketzanzibar_sale
  FOR SELECT TO supermarketzanzibar_rls
  USING (
    app_rls.is_platform_read()
    OR (app_rls.is_store() AND app_rls.user_in_store(user_id))
    OR app_rls.sale_visible(id)
  );

DROP POLICY IF EXISTS rls_select ON supermarketzanzibar_notification;
CREATE POLICY rls_select ON supermarketzanzibar_notification
  FOR SELECT TO supermarketzanzibar_rls
  USING (
    app_rls.is_platform_read()
    OR (
      app_rls.is_store()
      AND (
        app_rls.own_user(recipient_id)
        OR app_rls.user_in_store(recipient_id)
      )
    )
  );
