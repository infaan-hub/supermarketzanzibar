import { describe, expect, it } from "vitest";
import {
  effectiveSubscriptionEnd,
  isSubscriptionLoginAllowed,
  subscriptionNotice,
  subscriptionNoticeDedupeKey,
  subscriptionStatus,
} from "../lib/subscription";

const START = new Date("2026-01-01T00:00:00.000Z");
const END = new Date("2026-01-31T00:00:00.000Z");
const WINDOW = { startAt: START, endAt: END, bonusDays: 0 };

describe("supermarket subscription windows", () => {
  it("treats a window with no dates as not subscribed (sign-in blocked)", () => {
    const unset = { startAt: null, endAt: null, bonusDays: 0 };
    expect(subscriptionStatus(unset, new Date("2026-06-01T00:00:00Z"))).toBe(
      "not-set",
    );
    expect(
      isSubscriptionLoginAllowed(unset, new Date("2026-06-01T00:00:00Z")),
    ).toBe(false);
    expect(subscriptionNotice(unset, new Date("2026-06-01T00:00:00Z"))).toBeNull();
  });

  it("allows sign-in only inside an active window", () => {
    expect(
      isSubscriptionLoginAllowed(WINDOW, new Date("2026-01-15T00:00:00Z")),
    ).toBe(true);
    expect(
      isSubscriptionLoginAllowed(WINDOW, new Date("2025-12-31T00:00:00Z")),
    ).toBe(false);
    expect(isSubscriptionLoginAllowed(WINDOW, END)).toBe(false);
  });

  it("is scheduled before start, active inside, ended after effective end", () => {
    expect(subscriptionStatus(WINDOW, new Date("2025-12-31T00:00:00Z"))).toBe(
      "scheduled",
    );
    expect(subscriptionStatus(WINDOW, new Date("2026-01-15T00:00:00Z"))).toBe(
      "active",
    );
    expect(subscriptionStatus(WINDOW, END)).toBe("ended");
    expect(subscriptionStatus(WINDOW, new Date("2026-02-01T00:00:00Z"))).toBe(
      "ended",
    );
  });

  it("bonus days extend the effective end", () => {
    const withBonus = { ...WINDOW, bonusDays: 5 };
    expect(effectiveSubscriptionEnd(END, 5)).toEqual(
      new Date("2026-02-05T00:00:00.000Z"),
    );
    expect(
      subscriptionStatus(withBonus, new Date("2026-02-03T00:00:00Z")),
    ).toBe("active");
    expect(subscriptionStatus(withBonus, new Date("2026-02-05T00:00:00Z"))).toBe(
      "ended",
    );
  });

  it("fires 3-day, 24-hour, then ended notices at the right times", () => {
    expect(
      subscriptionNotice(WINDOW, new Date("2026-01-20T00:00:00Z")),
    ).toBeNull();
    expect(
      subscriptionNotice(WINDOW, new Date("2026-01-28T12:00:00Z"))?.threshold,
    ).toBe("3D");
    expect(
      subscriptionNotice(WINDOW, new Date("2026-01-30T12:00:00Z"))?.threshold,
    ).toBe("24H");
    expect(subscriptionNotice(WINDOW, END)?.threshold).toBe("ENDED");
    // Nothing before the window starts, even with a short window.
    expect(
      subscriptionNotice(WINDOW, new Date("2025-12-31T12:00:00Z")),
    ).toBeNull();
  });

  it("counts notices against the bonus-extended end", () => {
    const withBonus = { ...WINDOW, bonusDays: 5 };
    expect(
      subscriptionNotice(withBonus, new Date("2026-02-02T12:00:00Z"))
        ?.threshold,
    ).toBe("3D");
    expect(
      subscriptionNotice(withBonus, new Date("2026-02-04T12:00:00Z"))
        ?.threshold,
    ).toBe("24H");
  });

  it("builds stable dedupe keys per user, end, and threshold", () => {
    expect(subscriptionNoticeDedupeKey(1n, 7n, END, "24H")).toBe(
      "SUBSCRIPTION_24H:1:1769817600000:7",
    );
    expect(subscriptionNoticeDedupeKey("1", "7", END, "3D")).not.toBe(
      subscriptionNoticeDedupeKey("1", "7", END, "24H"),
    );
  });
});
