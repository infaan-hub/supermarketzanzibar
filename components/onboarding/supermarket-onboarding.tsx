"use client";

// First-run introduction in the installed app, shown on a supermarket's
// own `/login/<id>` page (Android, iOS, desktop standalone) until skipped
// or finished for that supermarket: app intro, POS steps, product/stock
// steps, then the supermarket's identity into its login form.

import * as React from "react";
import Image from "next/image";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import {
  MapPinIcon,
  MarketplaceMark,
  PhoneIcon,
} from "@/components/ui/icons";
import {
  ONBOARDING_SLIDE_COUNT,
  onboardingProgress,
  onboardingStorageKey,
  shouldShowOnboarding,
} from "@/lib/onboarding";
import { isStandaloneDisplay } from "@/lib/push-client";
import { supermarketLoginUrl } from "@/lib/supermarket-links";
import type { PublicSupermarket } from "@/types/api";

const SLIDE_LABELS = [
  "Welcome",
  "Point of sale",
  "Products and stock",
  "Sign in",
] as const;

const POS_STEPS = [
  {
    title: "Open Point of Sale",
    description:
      "Choose Point of Sale from the sidebar, or the POS tab in the app bottom bar.",
  },
  {
    title: "Scan a barcode",
    description: "Use the camera scanner. Each scanned unit joins the cart.",
  },
  {
    title: "Take payment",
    description: "Pick cash, mobile money, or card, then confirm the payment.",
  },
  {
    title: "Receipt",
    description: "Print the receipt for the customer once payment is confirmed.",
  },
] as const;

const PRODUCT_STEPS = [
  {
    title: "Add the product",
    description:
      "In Products, enter the name, category, price, and opening stock.",
  },
  {
    title: "Add more stock",
    description: "When a delivery arrives, add the new units to the product.",
  },
  {
    title: "Print barcode labels",
    description:
      "Open the product under Print Labels, view a barcode, and download its PDF label.",
  },
] as const;

function StepList({
  steps,
}: {
  steps: readonly { title: string; description: string }[];
}) {
  return (
    <ol className="space-y-4">
      {steps.map((step, index) => (
        <li key={step.title} className="flex gap-3">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-xs font-semibold text-white tabular-nums">
            {index + 1}
          </span>
          <span>
            <span className="block text-sm font-medium text-white">
              {step.title}
            </span>
            <span className="mt-0.5 block text-sm leading-relaxed text-white/60">
              {step.description}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

export function SupermarketOnboarding({
  supermarket,
}: {
  supermarket: PublicSupermarket;
}) {
  const { user } = useAuth();
  const [visible, setVisible] = React.useState(false);
  const [slide, setSlide] = React.useState(0);

  const loginUrl = React.useMemo(() => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://infaanmarketplace.vercel.app";
    return supermarketLoginUrl(origin, supermarket.id);
  }, [supermarket.id]);

  const finish = React.useCallback(() => {
    try {
      window.localStorage.setItem(onboardingStorageKey(supermarket.id), "1");
    } catch {
      // Storage unavailable (private mode) — just close for this session.
    }
    setVisible(false);
  }, [supermarket.id]);

  React.useEffect(() => {
    if (user) return;
    let completed = false;
    try {
      completed =
        window.localStorage.getItem(onboardingStorageKey(supermarket.id)) ===
        "1";
    } catch {
      completed = false;
    }
    if (
      shouldShowOnboarding({ standalone: isStandaloneDisplay(), completed })
    ) {
      setVisible(true);
    }
  }, [supermarket.id, user]);

  React.useEffect(() => {
    if (!visible) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish();
      if (event.key === "ArrowRight")
        setSlide((current) => Math.min(current + 1, ONBOARDING_SLIDE_COUNT - 1));
      if (event.key === "ArrowLeft")
        setSlide((current) => Math.max(current - 1, 0));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [visible, finish]);

  if (!visible) return null;

  const isLastSlide = slide >= ONBOARDING_SLIDE_COUNT - 1;

  return (
    <div
      className="fixed inset-0 z-[100] overflow-y-auto bg-canvas print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Welcome to ${supermarket.name}`}
    >
      <div className="flex min-h-dvh items-center justify-center p-4">
        <section className="w-full max-w-[420px] rounded-xl border border-border bg-[#252528] p-6 shadow-card">
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FCFAEE]">
                <MarketplaceMark className="h-5 w-auto max-w-[80%]" />
              </span>
              <span className="truncate font-display text-sm font-bold text-white">
                Marketplace
              </span>
            </div>
            {!isLastSlide && (
              <button
                type="button"
                onClick={finish}
                className="shrink-0 cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-white/60 transition-colors hover:text-white"
              >
                Skip
              </button>
            )}
          </div>

          <div className="mt-5">
            <div
              className="h-1 overflow-hidden rounded-full bg-white/10"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={onboardingProgress(slide)}
              aria-label={`Step ${slide + 1} of ${ONBOARDING_SLIDE_COUNT}`}
            >
              <div
                className="h-full bg-primary transition-[width] duration-300"
                style={{ width: `${onboardingProgress(slide)}%` }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-white/45">
              <span>{SLIDE_LABELS[slide] ?? "Welcome"}</span>
              <span className="tabular-nums">
                {slide + 1} of {ONBOARDING_SLIDE_COUNT}
              </span>
            </div>
          </div>

          <div className="min-h-[264px] pt-6">
            {slide === 0 && (
              <div className="text-center">
                <Image
                  src="/icon-512.png"
                  alt="Marketplace Zanzibar app icon"
                  width={512}
                  height={512}
                  className="mx-auto h-20 w-20 rounded-[22%] border border-border"
                />
                <h2 className="mt-5 font-display text-xl font-bold text-white">
                  Marketplace Zanzibar
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-white/65">
                  Staff app for{" "}
                  <span className="font-medium text-white">
                    {supermarket.name}
                  </span>
                  . Sign in with the account assigned to you at this
                  supermarket.
                </p>
              </div>
            )}

            {slide === 1 && (
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Sell with Point of Sale
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-white/65">
                  From the first scan to the printed receipt.
                </p>
                <div className="mt-5">
                  <StepList steps={POS_STEPS} />
                </div>
              </div>
            )}

            {slide === 2 && (
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Add products and stock
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-white/65">
                  Keep the catalogue and shelf counts up to date.
                </p>
                <div className="mt-5">
                  <StepList steps={PRODUCT_STEPS} />
                </div>
              </div>
            )}

            {slide === 3 && (
              <div className="text-center">
                {supermarket.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={supermarket.image_url}
                    alt=""
                    className="mx-auto h-20 w-20 rounded-full object-cover ring-1 ring-white/15"
                  />
                ) : (
                  <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-white/[0.07] font-display text-xl font-bold text-white ring-1 ring-white/15">
                    {initialsOf(supermarket.name)}
                  </span>
                )}
                <h2 className="mt-4 font-display text-xl font-bold text-white">
                  {supermarket.name}
                </h2>
                {(supermarket.location || supermarket.phone) && (
                  <div className="mt-2 space-y-1 text-sm text-white/65">
                    {supermarket.location ? (
                      <p className="flex items-center justify-center gap-1.5">
                        <MapPinIcon className="h-4 w-4 shrink-0 text-white/40" />
                        {supermarket.location}
                      </p>
                    ) : null}
                    {supermarket.phone ? (
                      <p className="flex items-center justify-center gap-1.5">
                        <PhoneIcon className="h-4 w-4 shrink-0 text-white/40" />
                        {supermarket.phone}
                      </p>
                    ) : null}
                  </div>
                )}
                <Button size="lg" className="mt-6 w-full" onClick={finish}>
                  Get Started
                </Button>
                <p className="mt-4 break-all font-mono text-[11px] leading-relaxed text-white/40">
                  {loginUrl}
                </p>
              </div>
            )}
          </div>

          {!isLastSlide && (
            <div className="mt-6 flex items-center justify-between border-t border-white/[0.08] pt-4">
              <Button
                variant="ghost"
                size="sm"
                disabled={slide === 0}
                onClick={() => setSlide((current) => Math.max(current - 1, 0))}
              >
                Back
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  setSlide((current) =>
                    Math.min(current + 1, ONBOARDING_SLIDE_COUNT - 1),
                  )
                }
              >
                Next
              </Button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
