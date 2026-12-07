-- Supermarket staff subscription window (admin-managed per supermarket).
ALTER TABLE "supermarketzanzibar_supermarket" ADD COLUMN IF NOT EXISTS "subscription_start_at" TIMESTAMPTZ(6);
ALTER TABLE "supermarketzanzibar_supermarket" ADD COLUMN IF NOT EXISTS "subscription_end_at" TIMESTAMPTZ(6);
ALTER TABLE "supermarketzanzibar_supermarket" ADD COLUMN IF NOT EXISTS "subscription_bonus_days" INTEGER NOT NULL DEFAULT 0;
