"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SkeletonText } from "@/components/ui/skeleton";
import { SupermarketLogoIcon } from "@/components/ui/icons";
import { useAuth } from "@/components/auth/auth-provider";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { isAdminRole } from "@/lib/auth/roles";
import { fetchSupermarketsSummary } from "@/lib/api";
import { formatCount, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SupermarketsSummaryResponse } from "@/types/api";

/**
 * All-supermarkets summary for admin pages: one row per registered
 * supermarket with staff seats, assigned products, confirmed sales, and
 * stock movement totals, plus a totals line including the shared catalogue.
 * The row matching the current scope selection (if any) is highlighted.
 */
export function SupermarketSummary() {
  const { user } = useAuth();
  const { supermarketId: scopeSupermarketId } = useSupermarketScope();
  const [summary, setSummary] =
    useState<SupermarketsSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = isAdminRole(user?.role);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetchSupermarketsSummary()
      .then((response) => {
        if (!cancelled) setSummary(response);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load supermarket summary.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  if (!isAdmin) return null;

  const totals = summary?.totals;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Supermarkets summary</CardTitle>
        {totals && (
          <p className="mt-0.5 text-xs text-muted">
            {totals.supermarkets} supermarkets · {totals.managers} managers ·{" "}
            {totals.marketmasters} marketmasters · {totals.products} assigned
            products (+{totals.sharedProducts} shared) ·{" "}
            {formatCount(totals.salesOrders)} confirmed orders ·{" "}
            {formatMoney(totals.salesRevenue)} revenue
          </p>
        )}
      </CardHeader>
      <CardContent>
        {loading ? (
          <SkeletonText lines={3} />
        ) : error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : !summary || summary.supermarkets.length === 0 ? (
          <p className="text-sm text-muted">
            No supermarkets registered yet. Register one from{" "}
            <Link href="/admin/supermarket" className="font-medium text-primary hover:underline">
              Supermarkets
            </Link>
            .
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b border-border/70 text-muted">
                  <th className="py-2 pr-3 font-medium">Supermarket</th>
                  <th className="px-3 py-2 font-medium">Staff</th>
                  <th className="px-3 py-2 text-right font-medium">Products</th>
                  <th className="px-3 py-2 text-right font-medium">Sales</th>
                  <th className="py-2 pl-3 text-right font-medium">
                    Stock IN / OUT
                  </th>
                </tr>
              </thead>
              <tbody>
                {summary.supermarkets.map((supermarket) => {
                  const highlighted = supermarket.id === scopeSupermarketId;
                  return (
                    <tr
                      key={supermarket.id}
                      className={cn(
                        "border-b border-border/50 last:border-0",
                        highlighted && "bg-primary/10",
                      )}
                    >
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2.5">
                          {supermarket.image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={supermarket.image_url}
                              alt=""
                              className="h-8 w-8 shrink-0 rounded-lg object-cover"
                            />
                          ) : (
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-muted">
                              <SupermarketLogoIcon className="h-4 w-4" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-foreground">
                              {supermarket.name}
                            </p>
                            <p className="truncate text-[11px] text-muted">
                              {supermarket.location}
                              {supermarket.location && supermarket.phone
                                ? " · "
                                : ""}
                              {supermarket.phone}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-muted">
                        {supermarket.managersCount}/{summary.managerLimit}{" "}
                        managers · {supermarket.marketmastersCount}/
                        {summary.marketmasterLimit} marketmasters
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-foreground">
                        {formatCount(supermarket.productsCount)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-foreground">
                        {formatCount(supermarket.salesOrders)} ·{" "}
                        {formatMoney(supermarket.salesRevenue)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pl-3 text-right tabular-nums text-muted">
                        +{formatCount(supermarket.movementsIn)} / −
                        {formatCount(supermarket.movementsOut)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
