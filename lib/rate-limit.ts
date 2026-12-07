// In-memory sign-in rate limiting for the login endpoints.
//
// Failed attempts are tracked per identifier (username/email as typed)
// and per client IP over a sliding 10-minute window. Reaching the limit
// blocks further attempts — even with correct credentials — with HTTP
// 429 until the window passes; a successful sign-in clears the counters.
// This complements the failed-login burst alerts in lib/notifications.
//
// Note: counters live in process memory, so on serverless they are
// per-instance and reset on cold starts — defence in depth alongside
// the admin burst alerts, not a distributed quota.

export const LOGIN_RATE_LIMIT_MAX_FAILURES = 5;
export const LOGIN_RATE_LIMIT_IP_MAX_FAILURES = 30;
export const LOGIN_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

const failuresByIdentifier = new Map<string, number[]>();
const failuresByIp = new Map<string, number[]>();

function pruneWindow(
  map: Map<string, number[]>,
  key: string,
  nowMs: number,
): number[] {
  const recent = (map.get(key) ?? []).filter(
    (timestamp) => nowMs - timestamp < LOGIN_RATE_LIMIT_WINDOW_MS,
  );
  if (recent.length > 0) map.set(key, recent);
  else map.delete(key);
  return recent;
}

/** Drop fully-expired keys occasionally so idle maps cannot grow forever. */
function sweepExpired(map: Map<string, number[]>, nowMs: number): void {
  if (map.size < 1000) return;
  for (const key of [...map.keys()]) pruneWindow(map, key, nowMs);
}

function identifierKey(identifier: string): string {
  return identifier.trim().toLowerCase();
}

export interface LoginRateLimitDecision {
  blocked: boolean;
  retryAfterSeconds: number;
}

/** Whether another sign-in attempt is allowed right now for this
 *  identifier/IP pair, and how long to wait when it is not. */
export function checkLoginRateLimit(
  identifier: string,
  ip?: string | null,
  nowMs: number = Date.now(),
): LoginRateLimitDecision {
  const key = identifierKey(identifier);
  if (key) {
    const recent = pruneWindow(failuresByIdentifier, key, nowMs);
    if (recent.length >= LOGIN_RATE_LIMIT_MAX_FAILURES) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((recent[0] + LOGIN_RATE_LIMIT_WINDOW_MS - nowMs) / 1000),
        ),
      };
    }
  }

  const ipKey = ip?.trim();
  if (ipKey) {
    const recent = pruneWindow(failuresByIp, ipKey, nowMs);
    if (recent.length >= LOGIN_RATE_LIMIT_IP_MAX_FAILURES) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((recent[0] + LOGIN_RATE_LIMIT_WINDOW_MS - nowMs) / 1000),
        ),
      };
    }
  }

  return { blocked: false, retryAfterSeconds: 0 };
}

/** Record one failed sign-in attempt against identifier and IP. */
export function recordLoginFailure(
  identifier: string,
  ip?: string | null,
  nowMs: number = Date.now(),
): void {
  const key = identifierKey(identifier);
  if (key) {
    const recent = pruneWindow(failuresByIdentifier, key, nowMs);
    recent.push(nowMs);
    failuresByIdentifier.set(key, recent);
  }
  const ipKey = ip?.trim();
  if (ipKey) {
    const recent = pruneWindow(failuresByIp, ipKey, nowMs);
    recent.push(nowMs);
    failuresByIp.set(ipKey, recent);
  }
  sweepExpired(failuresByIdentifier, nowMs);
  sweepExpired(failuresByIp, nowMs);
}

/** Clear failure counters after a successful sign-in. */
export function clearLoginFailures(
  identifier: string,
  ip?: string | null,
): void {
  const key = identifierKey(identifier);
  if (key) failuresByIdentifier.delete(key);
  const ipKey = ip?.trim();
  if (ipKey) failuresByIp.delete(ipKey);
}

/** Test hook: reset all counters between cases. */
export function resetLoginRateLimit(): void {
  failuresByIdentifier.clear();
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
