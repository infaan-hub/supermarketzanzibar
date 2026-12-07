"use client";

import { usePathname } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { SupermarketLogoIcon } from "@/components/ui/icons";
import { useMySupermarket } from "@/hooks/useMySupermarket";
import { isManagerOnlyRole, isMarketMasterRole } from "@/lib/auth/roles";

/**
 * Compact assigned-supermarket brand row (logo, name, location, phone) shown
 * to managers and marketmasters. Rendered only on their portal home pages
 * (`/manager` and `/market`) — not on sub-pages inside those portals or on
 * root routes. Renders nothing when the user has no supermarket assigned.
 */
export function SupermarketBrand() {
  const { user } = useAuth();
  const supermarket = useMySupermarket();
  const pathname = usePathname();
  const onPortalHome = pathname === "/manager" || pathname === "/market";

  if (
    !onPortalHome ||
    !(isMarketMasterRole(user?.role) || isManagerOnlyRole(user?.role)) ||
    !supermarket
  )
    return null;

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-[#232327] px-4 py-3">
      {supermarket.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={supermarket.image_url}
          alt=""
          className="h-10 w-10 shrink-0 rounded-lg object-cover"
        />
      ) : (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#4CAF50]/15 text-[#7ed784]">
          <SupermarketLogoIcon className="h-5 w-5" />
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-foreground">
          {supermarket.name}
        </p>
        <p className="truncate text-xs text-muted">
          {supermarket.location}
          {supermarket.location && supermarket.phone ? " · " : ""}
          {supermarket.phone}
        </p>
      </div>
    </div>
  );
}
