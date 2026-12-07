import { describe, expect, it } from "vitest";
import {
  ONBOARDING_SLIDE_COUNT,
  onboardingProgress,
  onboardingStorageKey,
  shouldShowOnboarding,
} from "../lib/onboarding";

describe("supermarket onboarding helpers", () => {
  it("scopes completion storage per supermarket", () => {
    expect(onboardingStorageKey("1")).toBe("sz-onboarding-v2:1");
    expect(onboardingStorageKey("12")).toBe("sz-onboarding-v2:12");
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
});
