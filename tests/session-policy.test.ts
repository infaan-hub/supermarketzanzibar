// Session-kind lifetime policy: browser sessions expire absolutely 3 hours
// after sign-in; installed-app sessions use a long sliding window so they
// stay signed in until explicit sign-out.

import { describe, expect, it } from "vitest";
import {
  normalizeSessionClientKind,
  refreshSessionDeadline,
} from "../lib/auth/jwt";
import {
  APP_REFRESH_TOKEN_TTL_SECONDS,
  BROWSER_SESSION_TTL_SECONDS,
} from "../lib/env";

const NOW = 1_700_000_000;

describe("normalizeSessionClientKind", () => {
  it("treats only an explicit app hint as an installed app", () => {
    expect(normalizeSessionClientKind("app")).toBe("app");
    expect(normalizeSessionClientKind("browser")).toBe("browser");
    expect(normalizeSessionClientKind(undefined)).toBe("browser");
    expect(normalizeSessionClientKind(null)).toBe("browser");
    expect(normalizeSessionClientKind("desktop")).toBe("browser");
    expect(normalizeSessionClientKind(42)).toBe("browser");
  });
});

describe("refreshSessionDeadline", () => {
  it("gives a new browser session an absolute 3-hour deadline", () => {
    expect(refreshSessionDeadline("browser", NOW)).toBe(
      NOW + BROWSER_SESSION_TTL_SECONDS,
    );
    expect(BROWSER_SESSION_TTL_SECONDS).toBe(3 * 60 * 60);
  });

  it("never extends a browser deadline on refresh", () => {
    const deadline = NOW + 1_800;
    expect(refreshSessionDeadline("browser", NOW + 900, deadline)).toBe(
      deadline,
    );
    // An already-passed deadline stays passed so callers reject the refresh.
    expect(refreshSessionDeadline("browser", NOW + 900, NOW - 1)).toBe(
      NOW - 1,
    );
  });

  it("slides the app deadline forward on every issuance", () => {
    expect(refreshSessionDeadline("app", NOW)).toBe(
      NOW + APP_REFRESH_TOKEN_TTL_SECONDS,
    );
    expect(
      refreshSessionDeadline("app", NOW + 86_400, NOW + 1_000),
    ).toBe(NOW + 86_400 + APP_REFRESH_TOKEN_TTL_SECONDS);
  });
});
