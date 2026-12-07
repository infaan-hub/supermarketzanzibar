-- Persistent per-account sign-in lockout: counts failed attempts and
-- locks the account (until an admin unblocks it) at the threshold.
ALTER TABLE "supermarketzanzibar_customuser" ADD COLUMN IF NOT EXISTS "failed_login_attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "supermarketzanzibar_customuser" ADD COLUMN IF NOT EXISTS "login_locked_at" TIMESTAMPTZ(6);
