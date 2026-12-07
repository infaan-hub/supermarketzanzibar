import { beforeEach, describe, expect, it } from "vitest";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  extractClientIp,
  recordLoginFailure,
  resetLoginRateLimit,
} from "../lib/rate-limit";

const T0 = 1_700_000_000_000;

describe("login rate limiting", () => {
  beforeEach(() => resetLoginRateLimit());

  it("allows attempts initially and blocks after 5 identifier failures", () => {
    expect(checkLoginRateLimit("alice", null, T0).blocked).toBe(false);
    for (let i = 0; i < 5; i++) recordLoginFailure("alice", null, T0 + i * 1000);
    const decision = checkLoginRateLimit("alice", null, T0 + 5000);
    expect(decision.blocked).toBe(true);
    expect(decision.retryAfterSeconds).toBeGreaterThan(0);
    expect(decision.retryAfterSeconds).toBeLessThanOrEqual(600);
    // Other identifiers are unaffected.
    expect(checkLoginRateLimit("bob", null, T0 + 5000).blocked).toBe(false);
  });

  it("unblocks once the 10-minute window has passed", () => {
    for (let i = 0; i < 5; i++) recordLoginFailure("alice", null, T0);
    expect(checkLoginRateLimit("alice", null, T0 + 10 * 60_000).blocked).toBe(
      false,
    );
  });

  it("is case/whitespace-insensitive per identifier and clears on success", () => {
    for (let i = 0; i < 5; i++) recordLoginFailure("  Alice ", null, T0);
    expect(checkLoginRateLimit("alice", null, T0).blocked).toBe(true);
    clearLoginFailures("alice", null);
    expect(checkLoginRateLimit("alice", null, T0).blocked).toBe(false);
  });

  it("limits credential stuffing per IP across identifiers", () => {
    for (let i = 0; i < 30; i++) {
      recordLoginFailure(`user${i}`, "203.0.113.7", T0);
    }
    expect(checkLoginRateLimit("someone-new", "203.0.113.7", T0).blocked).toBe(
      true,
    );
    expect(checkLoginRateLimit("someone-new", "198.51.100.9", T0).blocked).toBe(
      false,
    );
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
