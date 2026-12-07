// Centralized environment configuration. Secrets are read lazily from
// process.env so `next build` and unit tests that do not hit runtime secrets
// never fail at module import time.

function required(name: string, value: string | undefined): string {
  if (!value || value.trim() === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

function optional(value: string | undefined): string {
  return (value ?? "").trim();
}

export const env = {
  get databaseUrl(): string {
    return required("DATABASE_URL", process.env.DATABASE_URL);
  },
  get testDatabaseUrl(): string {
    return optional(process.env.TEST_DATABASE_URL);
  },
  get jwtSecret(): string {
    return required("JWT_SECRET", process.env.JWT_SECRET);
  },
  get googleClientId(): string {
    return optional(process.env.GOOGLE_CLIENT_ID);
  },
  get appUrl(): string {
    return optional(process.env.NEXT_PUBLIC_APP_URL) || "http://localhost:3000";
  },
  /** Public origin baked into QR codes, share links, and Open Graph URLs.
   *  `NEXT_PUBLIC_APP_URL` wins unless it points at localhost (a common
   *  local `.env` value); the production deployment URL is the fallback. */
  get publicUrl(): string {
    const configured = optional(process.env.NEXT_PUBLIC_APP_URL).replace(
      /\/+$/,
      "",
    );
    if (
      configured &&
      !/(^|\/\/)(localhost|127\.0\.0\.1)(:|\/|$)/.test(configured)
    ) {
      return configured;
    }
    return "https://infaanmarketplace.vercel.app";
  },
  get nodeEnv(): string {
    return process.env.NODE_ENV ?? "development";
  },
  get isProduction(): boolean {
    return this.nodeEnv === "production";
  },
  get smtpConfigured(): boolean {
    return Boolean(optional(process.env.SMTP_HOST));
  },
  /** Enables the admin "send test notification" sender at /admin/notification. */
  get notificationTestEnabled(): boolean {
    const value = optional(process.env.NOTIFICATION_TEST_ENABLED).toLowerCase();
    return value === "true" || value === "1";
  },
  /** VAPID public key for Web Push (safe to expose to clients). */
  get vapidPublicKey(): string {
    return optional(process.env.VAPID_PUBLIC_KEY);
  },
  /** VAPID private key for Web Push (server-side only). */
  get vapidPrivateKey(): string {
    return optional(process.env.VAPID_PRIVATE_KEY);
  },
  /** VAPID subject (mailto: or https URL identifying the sender). Apple
   * Push rejects mailto subjects on non-resolving domains (BadJwtToken),
   * so the production URL is used. */
  get vapidSubject(): string {
    return (
      optional(process.env.VAPID_SUBJECT) ||
      "https://infaanmarketplace.vercel.app"
    );
  },
  /** True when both VAPID keys are configured and Web Push can be sent. */
  get webPushEnabled(): boolean {
    return Boolean(this.vapidPublicKey && this.vapidPrivateKey);
  },
};

export const ACCESS_TOKEN_TTL_SECONDS = 30 * 60; // 30 minutes
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
