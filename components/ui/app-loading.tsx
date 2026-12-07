// Shared full-screen loading screen: small app icon (same mark and tile
// size as the sidebar top) with a short status line. Used by the auth
// guard while the session resolves and by the route-level `app/loading.tsx`
// during segment transitions.

import { MarketplaceMark } from "@/components/ui/icons";

export function AppLoading() {
  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-canvas px-4"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex h-11 w-11 animate-pulse items-center justify-center rounded-2xl bg-[#FCFAEE]">
          <MarketplaceMark className="h-6 w-auto max-w-[80%]" />
        </div>
        <p className="text-xs font-medium text-muted">Loading..</p>
      </div>
    </div>
  );
}
