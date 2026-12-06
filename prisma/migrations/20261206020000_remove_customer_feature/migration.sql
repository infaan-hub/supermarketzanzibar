-- Remove the customer-shopper feature: the Customer profile table, the
-- Sale -> Customer foreign key, and the per-sale customer-history flag.
--
-- Walk-in sales keep their free-text snapshot fields on Sale
-- (customer_full_name/email/phone/address, used on receipts); only the
-- linked-customer account/loyalty records are removed.
-- Idempotent: every statement is a no-op once the objects are gone.

ALTER TABLE "supermarketzanzibar_sale" DROP COLUMN IF EXISTS "customer_id";

ALTER TABLE "supermarketzanzibar_sale" DROP COLUMN IF EXISTS "customer_history_hidden";

DROP TABLE IF EXISTS "supermarketzanzibar_customer";
