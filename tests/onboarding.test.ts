import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ONBOARDING_SLIDE_COUNT,
  onboardingProgress,
  onboardingStorageKey,
  shouldShowOnboarding,
} from "../lib/onboarding";

describe("store onboarding helpers", () => {
  it("scopes completion storage per store", () => {
    expect(onboardingStorageKey("1")).toBe("sz-onboarding-v3:1");
    expect(onboardingStorageKey("12")).toBe("sz-onboarding-v3:12");
    expect(onboardingStorageKey("1")).not.toBe(onboardingStorageKey("2"));
  });

  it("only shows in the installed app and only until completed", () => {
    expect(shouldShowOnboarding({ standalone: true, completed: false })).toBe(
      true,
    );
    expect(shouldShowOnboarding({ standalone: true, completed: true })).toBe(
      false,
    );
    expect(shouldShowOnboarding({ standalone: false, completed: false })).toBe(
      false,
    );
    expect(shouldShowOnboarding({ standalone: false, completed: true })).toBe(
      false,
    );
  });

  it("fills the progress bar evenly across the four slides", () => {
    expect(ONBOARDING_SLIDE_COUNT).toBe(4);
    expect(onboardingProgress(0)).toBe(25);
    expect(onboardingProgress(1)).toBe(50);
    expect(onboardingProgress(2)).toBe(75);
    expect(onboardingProgress(3)).toBe(100);
    expect(onboardingProgress(-2)).toBe(25);
    expect(onboardingProgress(99)).toBe(100);
  });

  it("describes the onboarding/login flow as a store, never a supermarket", () => {
    const files = [
      "components/onboarding/supermarket-onboarding.tsx",
      "lib/onboarding.ts",
      "app/login/[id]/page.tsx",
      "app/login/[id]/store-login.tsx",
      "app/login/[id]/manifest.webmanifest/route.ts",
    ];
    const visibleWording = [
      "Your supermarket",
      "this supermarket",
      "Supermarket sign in",
      "per-supermarket",
      "Per-supermarket",
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
      for (const phrase of visibleWording) {
        expect(source, `${file} must not contain "${phrase}"`).not.toContain(
          phrase,
        );
      }
    }
    const onboarding = fs.readFileSync(
      path.join(
        process.cwd(),
        "components/onboarding/supermarket-onboarding.tsx",
      ),
      "utf8",
    );
    expect(onboarding).toContain("Your store,");
    expect(onboarding).toContain("sign-in for this store");
  });
});
