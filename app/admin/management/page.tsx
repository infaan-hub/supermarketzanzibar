// Admin supermarket management (`/admin/management`).
//
// Lists every registered supermarket; entering one opens its management
// area (`/admin/management/:id`) where the admin manages that store's
// products, categories, and stock.

"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { SkeletonText } from "@/components/ui/skeleton";
import { ArrowRightIcon, SupermarketLogoIcon } from "@/components/ui/icons";
import { fetchSupermarketsSummary } from "@/lib/api";
import { formatCount, formatMoney } from "@/lib/format";
import type { SupermarketSummaryRow } from "@/types/api";

export default function AdminManagementPage() {
  const [rows, setRows] = useState<SupermarketSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetchSupermarketsSummary();
        if (!cancelled) setRows(response.supermarkets ?? []);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load supermarkets.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) =>
      [row.name, row.location, row.phone]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [rows, search]);

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
      <PageHeader
        title="Supermarket Management"
        description="Enter a supermarket to manage its own products, categories, and stock."
      />

      <Input
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search by name, location, or phone…"
        aria-label="Search supermarkets"
        className="max-w-md"
      />

      {loading && rows.length === 0 ? (
        <SkeletonText lines={5} />
      ) : error ? (
        <Card>
          <CardContent className="space-y-3 p-6 text-center">
            <p className="text-sm text-danger">{error}</p>
            <Button
              variant="secondary"
              onClick={() => window.location.reload()}
            >
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : visible.length === 0 ? (
        <EmptyState
          title="No supermarkets found"
          description="Register a supermarket first, then enter it here to manage its products and categories."
          action={
            <Link href="/admin/supermarket">
              <Button>Go to supermarket registry</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
          {visible.map((supermarket) => (
            <Card key={supermarket.id} className="overflow-hidden">
              {supermarket.image_url ? (
                <div className="aspect-[2/1] w-full overflow-hidden bg-surface-subtle sm:aspect-[16/9]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={supermarket.image_url}
                    alt={supermarket.name}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : (
                <div className="flex aspect-[2/1] w-full items-center justify-center bg-surface-subtle text-muted sm:aspect-[16/9]">
                  <SupermarketLogoIcon className="h-8 w-8 sm:h-12 sm:w-12" />
                </div>
              )}
              <CardContent className="space-y-1.5 p-2.5 sm:space-y-2 sm:p-4">
                <div>
                  <p className="truncate font-display text-[13px] leading-tight font-semibold text-foreground sm:text-base">
                    {supermarket.name}
                  </p>
                  <p className="truncate text-[10px] leading-tight text-muted sm:text-xs">
                    {[supermarket.location, supermarket.phone]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>

                <p className="truncate text-[10px] leading-snug text-muted sm:text-xs">
                  {formatCount(supermarket.productsCount)} products ·{" "}
                  {formatCount(supermarket.salesOrders)} orders ·{" "}
                  {formatMoney(supermarket.salesRevenue)}
                </p>
                <p className="truncate text-[10px] leading-snug text-muted sm:text-xs">
                  Managers {supermarket.managersCount}/
                  {supermarket.managerLimit} · Marketmasters{" "}
                  {supermarket.marketmastersCount}/
                  {supermarket.marketmasterLimit}
                </p>

                <Link href={`/admin/management/${supermarket.id}`}>
                  <Button size="sm" className="w-full">
                    Enter supermarket
                    <ArrowRightIcon className="ml-1.5 h-3.5 w-3.5" />
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
