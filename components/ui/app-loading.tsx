// Shared full-screen loading screen: brand logo with a short status line.
// Used by the auth guard while the session resolves and by the route-level
// `app/loading.tsx` during segment transitions.

import { MarketplaceLogo } from "@/components/ui/icons";

export function AppLoading() {
  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-canvas px-4"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="animate-pulse rounded-2xl bg-[#FCFAEE] p-4 shadow-card">
          <MarketplaceLogo className="h-auto w-52 max-w-full" />
        </div>
        <p className="text-xs font-medium text-muted">Loading..</p>
      </div>
    </div>
  );
}
