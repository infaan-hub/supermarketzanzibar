"use client";

import { useEffect, useState } from "react";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/components/auth/auth-provider";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { isAdminRole } from "@/lib/auth/roles";
import { fetchSupermarkets } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Supermarket } from "@/types/api";

/**
 * Admin-only supermarket scope selector. Renders nothing for other roles;
 * the selection persists across admin pages via `useSupermarketScope`.
 */
export function SupermarketScopeSelect({
  className,
}: {
  className?: string;
}) {
  const { user } = useAuth();
  const { supermarketId, setSupermarketId } = useSupermarketScope();
  const [supermarkets, setSupermarkets] = useState<Supermarket[]>([]);

  const isAdmin = isAdminRole(user?.role);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetchSupermarkets()
      .then((response) => {
        if (!cancelled) setSupermarkets(response.supermarkets);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  if (!isAdmin) return null;

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <label
        htmlFor="supermarket-scope"
        className="shrink-0 text-xs font-medium text-muted"
      >
        Supermarket
      </label>
      <Select
        id="supermarket-scope"
        value={supermarketId}
        onChange={(event) => setSupermarketId(event.target.value)}
        className="h-9 w-56"
        aria-label="Filter by supermarket"
      >
        <option value="all">All supermarkets</option>
        {supermarkets.map((supermarket) => (
          <option key={supermarket.id} value={supermarket.id}>
            {supermarket.name}
          </option>
        ))}
      </Select>
    </div>
  );
}
