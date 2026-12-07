// Per-supermarket first-run onboarding for `/login/<id>` in the installed
// app. Completion is remembered per supermarket, so opening a different
// supermarket's gateway link shows its own contextual tutorial once.

export const ONBOARDING_VERSION = 3;
export const ONBOARDING_SLIDE_COUNT = 4;

/** localStorage key recording that this supermarket's onboarding is done. */
export function onboardingStorageKey(supermarketId: string): string {
  return `sz-onboarding-v${ONBOARDING_VERSION}:${supermarketId}`;
}

/**
 * The tutorial only runs in the installed app (standalone display on
 * Android, iOS, or desktop) and only until it is finished or skipped for
 * this supermarket.
 */
export function shouldShowOnboarding(args: {
  standalone: boolean;
  completed: boolean;
}): boolean {
  return args.standalone && !args.completed;
}

/** 0–100 fill for the slide progress bar. */
export function onboardingProgress(
  slideIndex: number,
  totalSlides: number = ONBOARDING_SLIDE_COUNT,
): number {
  if (!Number.isFinite(slideIndex) || totalSlides <= 0) return 0;
  const clamped = Math.min(Math.max(Math.trunc(slideIndex), 0), totalSlides - 1);
  return Math.round(((clamped + 1) / totalSlides) * 100);
}
