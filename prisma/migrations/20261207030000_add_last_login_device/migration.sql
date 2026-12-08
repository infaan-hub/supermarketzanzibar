-- Last sign-in device/IP per account, for new-device sign-in alerts.
ALTER TABLE "supermarketzanzibar_customuser" ADD COLUMN IF NOT EXISTS "last_login_device_id" VARCHAR(80);
ALTER TABLE "supermarketzanzibar_customuser" ADD COLUMN IF NOT EXISTS "last_login_ip" VARCHAR(64);
