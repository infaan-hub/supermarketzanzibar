import { beforeEach, describe, expect, it } from "vitest";
import {
  ACCOUNT_LOCKOUT_MAX_FAILURES,
  checkLoginRateLimit,
  clearLoginFailures,
  extractClientIp,
  recordLoginFailure,
  resetLoginRateLimit,
} from "../lib/rate-limit";

const T0 = 1_700_000_000_000;

describe("login IP rate limiting", () => {
  beforeEach(() => resetLoginRateLimit());

  it("locks accounts at 10 failed attempts (persistent, in auth service)", () => {
    expect(ACCOUNT_LOCKOUT_MAX_FAILURES).toBe(10);
  });

  it("allows attempts initially and blocks the IP after 30 failures", () => {
    expect(checkLoginRateLimit("203.0.113.7", T0).blocked).toBe(false);
    for (let i = 0; i < 30; i++) recordLoginFailure("203.0.113.7", T0 + i * 1000);
    const decision = checkLoginRateLimit("203.0.113.7", T0 + 31000);
    expect(decision.blocked).toBe(true);
    expect(decision.retryAfterSeconds).toBeGreaterThan(0);
    expect(decision.retryAfterSeconds).toBeLessThanOrEqual(600);
    // Other IPs are unaffected.
    expect(checkLoginRateLimit("198.51.100.9", T0 + 31000).blocked).toBe(false);
  });

  it("unblocks once the 10-minute window has passed", () => {
    for (let i = 0; i < 30; i++) recordLoginFailure("203.0.113.7", T0);
    expect(checkLoginRateLimit("203.0.113.7", T0 + 10 * 60_000).blocked).toBe(
      false,
    );
  });

  it("clears the IP counter on success", () => {
    for (let i = 0; i < 30; i++) recordLoginFailure("203.0.113.7", T0);
    expect(checkLoginRateLimit("203.0.113.7", T0).blocked).toBe(true);
    clearLoginFailures("203.0.113.7");
    expect(checkLoginRateLimit("203.0.113.7", T0).blocked).toBe(false);
  });

  it("extracts the client IP from proxy headers", () => {
    const forwarded = new Request("http://localhost/api/auth/login", {
      headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" },
    });
    expect(extractClientIp(forwarded)).toBe("203.0.113.7");

    const realIp = new Request("http://localhost/api/auth/login", {
      headers: { "x-real-ip": "198.51.100.9" },
    });
    expect(extractClientIp(realIp)).toBe("198.51.100.9");

    expect(
      extractClientIp(new Request("http://localhost/api/auth/login")),
    ).toBeNull();
  });
});
