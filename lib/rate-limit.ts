// Sign-in abuse protection.
//
// Per-IP throttle (this module, in-memory): failed attempts from one IP
// across accounts are capped per sliding 10-minute window with HTTP 429.
// Per-account lockout is persistent instead: services/auth.service.ts
// increments User.failedLoginAttempts on each failed credential check
// and locks the account (loginLockedAt) at ACCOUNT_LOCKOUT_MAX_FAILURES
// until an administrator unblocks it from the Users page.
//
// Note: the IP counters live in process memory, so on serverless they
// are per-instance and reset on cold starts — defence in depth
// alongside the persistent account lockout and admin burst alerts.

/** Failed attempts per account that lock it until an admin unblocks. */
export const ACCOUNT_LOCKOUT_MAX_FAILURES = 10;

/** Failed attempts per IP per window before HTTP 429 throttling. */
export const LOGIN_RATE_LIMIT_IP_MAX_FAILURES = 30;
export const LOGIN_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

const failuresByIp = new Map<string, number[]>();

function pruneWindow(key: string, nowMs: number): number[] {
  const recent = (failuresByIp.get(key) ?? []).filter(
    (timestamp) => nowMs - timestamp < LOGIN_RATE_LIMIT_WINDOW_MS,
  );
  if (recent.length > 0) failuresByIp.set(key, recent);
  else failuresByIp.delete(key);
  return recent;
}

/** Drop fully-expired keys occasionally so the map cannot grow forever. */
function sweepExpired(nowMs: number): void {
  if (failuresByIp.size < 1000) return;
  for (const key of [...failuresByIp.keys()]) pruneWindow(key, nowMs);
}

export interface LoginRateLimitDecision {
  blocked: boolean;
  retryAfterSeconds: number;
}

/** Whether another sign-in attempt is allowed from this IP right now. */
export function checkLoginRateLimit(
  ip?: string | null,
  nowMs: number = Date.now(),
): LoginRateLimitDecision {
  const key = ip?.trim();
  if (!key) return { blocked: false, retryAfterSeconds: 0 };

  const recent = pruneWindow(key, nowMs);
  if (recent.length >= LOGIN_RATE_LIMIT_IP_MAX_FAILURES) {
    return {
      blocked: true,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((recent[0] + LOGIN_RATE_LIMIT_WINDOW_MS - nowMs) / 1000),
      ),
    };
  }
  return { blocked: false, retryAfterSeconds: 0 };
}

/** Record one failed sign-in attempt from this IP. */
export function recordLoginFailure(
  ip?: string | null,
  nowMs: number = Date.now(),
): void {
  const key = ip?.trim();
  if (!key) return;
  const recent = pruneWindow(key, nowMs);
  recent.push(nowMs);
  failuresByIp.set(key, recent);
  sweepExpired(nowMs);
}

/** Clear the IP counter after a successful sign-in. */
export function clearLoginFailures(ip?: string | null): void {
  const key = ip?.trim();
  if (key) failuresByIp.delete(key);
}

/** Test hook: reset all counters between cases. */
export function resetLoginRateLimit(): void {
  failuresByIp.clear();
}

/** Best-effort client IP from proxy headers (Vercel sets x-forwarded-for). */
export function extractClientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || null;
}
