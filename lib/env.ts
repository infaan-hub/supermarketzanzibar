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

/** Every absolute http(s) origin inside a configured value, in order.
 *  Tolerates pasted lists like "https://prod.example, http://localhost:3000"
 *  where only the first URL is the real origin. */
function configuredOrigins(): string[] {
  const origins: string[] = [];
  for (const candidate of optional(process.env.NEXT_PUBLIC_APP_URL).split(
    /[\s,]+/,
  )) {
    if (!/^https?:\/\//i.test(candidate)) continue;
    try {
      const url = new URL(candidate);
      if (!origins.includes(url.origin)) origins.push(url.origin);
    } catch {
      // Ignore unparseable fragments.
    }
  }
  return origins;
}

function isLocalOrigin(origin: string): boolean {
  return /(^|\/\/)(localhost|127\.0\.0\.1)(:|\/|$)/.test(origin);
}

export const env = {
  get databaseUrl(): string {
    return required("DATABASE_URL", process.env.DATABASE_URL);
  },
  get jwtSecret(): string {
    return required("JWT_SECRET", process.env.JWT_SECRET);
  },
  /** Canonical app origin for metadata (`metadataBase`), never a pasted list. */
  get appUrl(): string {
    return configuredOrigins()[0] || "http://localhost:3000";
  },
  /** Public origin baked into QR codes, share links, and Open Graph URLs.
   *  `NEXT_PUBLIC_APP_URL` wins unless it points at localhost (a common
   *  local `.env` value); the production deployment URL is the fallback. */
  get publicUrl(): string {
    const configured = configuredOrigins().find(
      (origin) => !isLocalOrigin(origin),
    );
    return configured || "https://infaanmarketplace.vercel.app";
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
  /** Shared secret Vercel Cron presents to /api/cron/* routes. */
  get cronSecret(): string {
    return optional(process.env.CRON_SECRET);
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
// Browser sessions expire absolutely this long after sign-in, even with
// activity; the refresh token cannot be extended past the deadline.
export const BROWSER_SESSION_TTL_SECONDS = 3 * 60 * 60; // 3 hours
// Installed-app (standalone PWA on Android/iOS/desktop) sessions use a long
// sliding refresh window: every refresh extends it, so the app stays signed
// in until the user explicitly signs out.
export const APP_REFRESH_TOKEN_TTL_SECONDS = 365 * 24 * 60 * 60; // 365 days, sliding
// Legacy fallback for refresh tokens issued before session kinds existed.
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
