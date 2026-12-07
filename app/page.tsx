"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { AppLoading } from "@/components/ui/app-loading";
import { MarketplaceMark } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { fetchPublicSupermarkets } from "@/lib/api";
import { isStandaloneDisplay } from "@/lib/push-client";
import { recallLastSupermarketGateway } from "@/lib/supermarket-links";
import { consumeSessionEndedMessage } from "@/lib/auth/client";
import { ADMIN_LOGIN_PATH, defaultHomeForRole } from "@/lib/auth/roles";
import type { PublicSupermarket } from "@/types/api";

/**
 * Root entry: signed-in staff land on their portal home; guests see the
 * supermarket picker — each supermarket has its own `/login/<id>` sign-in
 * page for its assigned managers and marketmasters, and administrators sign
 * in at `/admin-admin/login`.
 */
function HomeInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading } = useAuth();

  const [supermarkets, setSupermarkets] = useState<PublicSupermarket[] | null>(
    null,
  );
  const [loadError, setLoadError] = useState(false);
  const [tick, setTick] = useState(0);
  const [sessionEnded, setSessionEnded] = useState<string | null>(null);

  useEffect(() => {
    setSessionEnded(consumeSessionEndedMessage());
  }, []);

  const rawNext = searchParams.get("next") || "";
  const safeNext =
    rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "";
  const nextQuery = safeNext ? `?next=${encodeURIComponent(safeNext)}` : "";

  useEffect(() => {
    if (loading) return;
    if (user) {
      router.replace(defaultHomeForRole(user.role));
    }
  }, [loading, router, user]);

  // Installed-app launches that land on `/` (e.g. iOS ignoring the
  // per-supermarket manifest start_url) go straight to the last
  // supermarket gateway opened on this device — its onboarding/login —
  // instead of stopping at this picker.
  useEffect(() => {
    if (loading || user) return;
    if (!isStandaloneDisplay()) return;
    const lastGateway = recallLastSupermarketGateway();
    if (lastGateway) {
      router.replace(`/login/${lastGateway}${nextQuery}`);
    }
  }, [loading, nextQuery, router, user]);

  useEffect(() => {
    if (loading || user) return;
    let cancelled = false;
    setLoadError(false);
    fetchPublicSupermarkets()
      .then((res) => {
        if (!cancelled) setSupermarkets(res.supermarkets);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [loading, tick, user]);

  if (loading || user) {
    return <AppLoading />;
  }

  return (
    <div className="flex min-h-[84vh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-2xl space-y-6">
        <div className="space-y-3 text-center">
          <span className="inline-flex items-center gap-3 text-foreground">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FCFAEE]">
              <MarketplaceMark className="h-5 w-auto max-w-[80%]" />
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight text-white">
              Marketplace
            </span>
          </span>
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Choose your supermarket
            </h1>
            <p className="text-sm text-muted">
              Each supermarket has its own sign-in page for its managers and
              marketmasters.
            </p>
          </div>
        </div>

        {sessionEnded && (
          <div
            role="alert"
            className="rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-center text-sm text-danger"
          >
            {sessionEnded}
          </div>
        )}

        {loadError ? (
          <div className="rounded-lg border border-border bg-white p-6 text-center shadow-card">
            <p className="text-sm text-muted">
              Unable to load supermarkets. Please try again.
            </p>
            <Button
              size="sm"
              className="mt-4"
              onClick={() => setTick((value) => value + 1)}
            >
              Retry
            </Button>
          </div>
        ) : supermarkets === null ? (
          <p className="text-center text-sm text-muted">Loading…</p>
        ) : supermarkets.length === 0 ? (
          <div className="rounded-lg border border-border bg-white p-6 text-center shadow-card">
            <p className="text-sm text-muted">
              No supermarkets are registered yet. Ask an administrator for
              access.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {supermarkets.map((supermarket) => (
              <Link
                key={supermarket.id}
                href={`/login/${supermarket.id}${nextQuery}`}
                className="group rounded-lg border border-border bg-white p-5 shadow-card transition-colors hover:border-primary/40"
              >
                <div className="flex items-center gap-3">
                  {supermarket.image_available && supermarket.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={supermarket.image_url}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-md object-cover"
                    />
                  ) : (
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-[#FCFAEE]">
                      <MarketplaceMark className="h-6 w-auto max-w-[80%]" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground group-hover:text-primary">
                      {supermarket.name}
                    </p>
                    {supermarket.location && (
                      <p className="truncate text-xs text-muted">
                        {supermarket.location}
                      </p>
                    )}
                    {supermarket.phone && (
                      <p className="truncate text-xs text-muted">
                        {supermarket.phone}
                      </p>
                    )}
                  </div>
                </div>
                <p className="mt-3 text-xs font-medium text-primary">
                  Sign in to this supermarket
                </p>
              </Link>
            ))}
          </div>
        )}

        <Link
          href={`${ADMIN_LOGIN_PATH}${nextQuery}`}
          className="block rounded-lg border border-border bg-white p-5 text-center shadow-card transition-colors hover:border-primary/40"
        >
          <p className="text-sm font-semibold text-foreground">
            Administrator sign in
          </p>
          <p className="mt-1 text-xs text-muted">
            Platform administrators only. Store staff use their supermarket
            login above.
          </p>
        </Link>
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<AppLoading />}>
      <HomeInner />
    </Suspense>
  );
}
