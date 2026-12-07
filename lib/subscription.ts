// Per-supermarket staff subscription windows: pure status/threshold math
// shared by the login gates, session checks, expiry notifications, and
// the admin subscription form. A window with no dates means the
// supermarket is not subscribed yet (sign-in blocked); bonus days
// extend the effective end.

export interface SubscriptionWindow {
  startAt: Date | null;
  endAt: Date | null;
  bonusDays: number;
}

export type SubscriptionStatus = "not-set" | "scheduled" | "active" | "ended";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The date access actually ends: end date plus any bonus (offer) days. */
export function effectiveSubscriptionEnd(
  endAt: Date | null,
  bonusDays: number,
): Date | null {
  if (!endAt) return null;
  const bonus = Number.isFinite(bonusDays)
    ? Math.max(0, Math.trunc(bonusDays))
    : 0;
  return bonus > 0
    ? new Date(endAt.getTime() + bonus * DAY_MS)
    : new Date(endAt.getTime());
}

export function subscriptionStatus(
  window: SubscriptionWindow,
  now: Date = new Date(),
): SubscriptionStatus {
  if (!window.startAt && !window.endAt) return "not-set";
  if (window.startAt && now.getTime() < window.startAt.getTime()) {
    return "scheduled";
  }
  const effectiveEnd = effectiveSubscriptionEnd(window.endAt, window.bonusDays);
  if (effectiveEnd && now.getTime() >= effectiveEnd.getTime()) {
    return "ended";
  }
  return "active";
}

/** Sign-in is allowed only inside an active subscription window — a
 *  supermarket with no window (not subscribed yet) is not allowed in. */
export function isSubscriptionLoginAllowed(
  window: SubscriptionWindow,
  now: Date = new Date(),
): boolean {
  return subscriptionStatus(window, now) === "active";
}

export type SubscriptionNoticeThreshold = "3D" | "24H" | "ENDED";

/**
 * The next expiry notice due for this window: ended once access lapses,
 * otherwise the 24-hour notice inside the last day and the 3-day notice
 * inside the last three days. Nothing before the window starts.
 */
export function subscriptionNotice(
  window: SubscriptionWindow,
  now: Date = new Date(),
): { threshold: SubscriptionNoticeThreshold; effectiveEnd: Date } | null {
  const effectiveEnd = effectiveSubscriptionEnd(window.endAt, window.bonusDays);
  if (!effectiveEnd) return null;
  if (window.startAt && now.getTime() < window.startAt.getTime()) return null;

  const remainingMs = effectiveEnd.getTime() - now.getTime();
  if (remainingMs <= 0) return { threshold: "ENDED", effectiveEnd };
  if (remainingMs <= DAY_MS) return { threshold: "24H", effectiveEnd };
  if (remainingMs <= 3 * DAY_MS) return { threshold: "3D", effectiveEnd };
  return null;
}

/** Stable per-recipient dedupe key for one notice about one effective end. */
export function subscriptionNoticeDedupeKey(
  supermarketId: bigint | string,
  userId: bigint | string,
  effectiveEnd: Date,
  threshold: SubscriptionNoticeThreshold,
): string {
  return `SUBSCRIPTION_${threshold}:${supermarketId.toString()}:${effectiveEnd.getTime()}:${userId.toString()}`;
}
