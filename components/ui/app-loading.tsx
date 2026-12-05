// Shared full-screen loading screen: brand logo with a short status line.
// Used by the auth guard while the session resolves and by the route-level
// `app/loading.tsx` during segment transitions.

import { SupermarketLogoIcon } from "@/components/ui/icons";

export function AppLoading() {
  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-canvas px-4"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex h-14 w-14 animate-pulse items-center justify-center rounded-2xl bg-primary text-white shadow-card">
          <SupermarketLogoIcon className="h-7 w-7" />
        </div>
        <div>
          <p className="font-display text-base font-semibold text-foreground">
            Marketplace
          </p>
          <p className="mt-1 text-xs font-medium text-muted">Loading..</p>
        </div>
      </div>
    </div>
  );
}
