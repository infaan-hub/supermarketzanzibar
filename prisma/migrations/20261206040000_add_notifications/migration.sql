-- Per-user persisted notifications for the header bell.
--
-- Rows are created server-side by business events (stock levels, pending
-- payments, account/supermarket administration, security) and addressed to a
-- single recipient; `supermarket_id` records the owning store when the event
-- belongs to one. `dedupe_key` (unique) suppresses repeat rows for the same
-- event/recipient while the original is unread.
-- Idempotent: CREATE TABLE/INDEX IF NOT EXISTS and guarded FK creation.

CREATE TABLE IF NOT EXISTS "supermarketzanzibar_notification" (
    "id" TEXT NOT NULL,
    "recipient_id" BIGINT NOT NULL,
    "supermarket_id" BIGINT,
    "type" VARCHAR(40) NOT NULL,
    "severity" VARCHAR(20) NOT NULL DEFAULT 'info',
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(500) NOT NULL DEFAULT '',
    "link_path" VARCHAR(255),
    "entity_type" VARCHAR(50),
    "entity_id" VARCHAR(80),
    "dedupe_key" VARCHAR(180),
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "supermarketzanzibar_notification_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "supermarketzanzibar_notification_dedupe_key_key"
    ON "supermarketzanzibar_notification" ("dedupe_key");

CREATE INDEX IF NOT EXISTS "supermarketzanzibar_notification_recipient_id_is_read_created_at_idx"
    ON "supermarketzanzibar_notification" ("recipient_id", "is_read", "created_at");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'supermarketzanzibar_notification_recipient_id_fkey'
    ) THEN
        ALTER TABLE "supermarketzanzibar_notification"
            ADD CONSTRAINT "supermarketzanzibar_notification_recipient_id_fkey"
            FOREIGN KEY ("recipient_id")
            REFERENCES "supermarketzanzibar_customuser" ("id")
            ON DELETE CASCADE
            ON UPDATE NO ACTION;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'supermarketzanzibar_notification_supermarket_id_fkey'
    ) THEN
        ALTER TABLE "supermarketzanzibar_notification"
            ADD CONSTRAINT "supermarketzanzibar_notification_supermarket_id_fkey"
            FOREIGN KEY ("supermarket_id")
            REFERENCES "supermarketzanzibar_supermarket" ("id")
            ON DELETE SET NULL
            ON UPDATE NO ACTION;
    END IF;
END
$$;
