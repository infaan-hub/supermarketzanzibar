-- Browser Web Push subscriptions (VAPID) per user/device.
--
-- Each row is one device endpoint subscribed to push notifications for a
-- user. Endpoints are globally unique; re-subscribing the same device updates
-- its keys. Idempotent: CREATE TABLE/INDEX IF NOT EXISTS, guarded FK.

CREATE TABLE IF NOT EXISTS "supermarketzanzibar_pushsubscription" (
    "id" TEXT NOT NULL,
    "user_id" BIGINT NOT NULL,
    "endpoint" VARCHAR(1024) NOT NULL,
    "p256dh" VARCHAR(255) NOT NULL,
    "auth" VARCHAR(255) NOT NULL,
    "user_agent" VARCHAR(512),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "supermarketzanzibar_pushsubscription_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "supermarketzanzibar_pushsubscription_endpoint_key"
    ON "supermarketzanzibar_pushsubscription" ("endpoint");

CREATE INDEX IF NOT EXISTS "supermarketzanzibar_pushsubscription_user_id_idx"
    ON "supermarketzanzibar_pushsubscription" ("user_id");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'supermarketzanzibar_pushsubscription_user_id_fkey'
    ) THEN
        ALTER TABLE "supermarketzanzibar_pushsubscription"
            ADD CONSTRAINT "supermarketzanzibar_pushsubscription_user_id_fkey"
            FOREIGN KEY ("user_id")
            REFERENCES "supermarketzanzibar_customuser" ("id")
            ON DELETE CASCADE
            ON UPDATE NO ACTION;
    END IF;
END
$$;
