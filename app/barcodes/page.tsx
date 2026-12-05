// Product Barcode Viewer (`/barcodes`).
//
// One premium card per product showing only its primary Code 128 barcode.
// Tapping a product opens `/barcodes/[id]` with every stock-unit barcode.

"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonText } from "@/components/ui/skeleton";
import { useAuth } from "@/components/auth/auth-provider";
import { isAdminRole, portalHref } from "@/lib/auth/roles";
import { fetchAllBarcodes } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import type { BulkBarcodeItem } from "@/types/api";

function labelSvgUrl(barcode: string): string {
  return `/api/barcodes/label?value=${encodeURIComponent(barcode)}&format=svg&height=11&scale=2`;
}

export default function BarcodesStudioPage() {
  const { user } = useAuth();
  const isViewOnly = isAdminRole(user?.role);
  const [items, setItems] = useState<BulkBarcodeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const res = await fetchAllBarcodes();
        if (!cancelled) setItems(res.barcodes);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to load barcodes.",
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

  // The API returns every registered label (primary + per-unit stock labels).
  // The list intentionally shows one card per product: its primary barcode.
  const primaryItems = useMemo(() => {
    const byProduct = new Map<string, BulkBarcodeItem>();
    for (const item of items) {
      if (!item.isPrimary) continue;
      if (!byProduct.has(item.productId)) byProduct.set(item.productId, item);
    }
    return Array.from(byProduct.values());
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return primaryItems;
    return primaryItems.filter(
      (i) =>
        i.productName.toLowerCase().includes(q) ||
        i.barcode.toLowerCase().includes(q) ||
        (i.categoryName ?? "").toLowerCase().includes(q),
    );
  }, [primaryItems, search]);

  if (loading) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-6">
        <SkeletonText lines={2} className="w-1/3" />
        <div className="h-72 rounded-lg border border-border p-6">
          <SkeletonText lines={6} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-6">
        <h1 className="font-display text-2xl font-bold">Product Barcodes</h1>
        <EmptyState title="Unable to load barcodes" description={error} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title="Product Barcodes"
        description={
          isViewOnly
            ? `Viewing the primary Code 128 barcode for ${primaryItems.length} products across the store (View-Only mode). Tap a product to see its stock barcodes.`
            : "Each card shows a product's primary Code 128 barcode. Tap a product to view all of its stock-unit barcodes and download PDF labels."
        }
        className="print:hidden"
        actions={
          <Input
            placeholder="Search products or barcodes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full sm:w-64"
          />
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Products ({filtered.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <EmptyState
              title="No product barcodes found"
              description="Register products on the Stock page to generate Code 128 labels."
            />
          ) : (
            <div className="grid max-h-[720px] grid-cols-1 gap-3 overflow-auto sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filtered.map((item) => (
                <Link
                  key={item.id}
                  href={portalHref(user?.role, `/barcodes/${item.productId}`)}
                  className="group flex flex-col rounded-xl border border-border bg-gradient-to-br from-surface-subtle to-background p-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {item.productName}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-muted">
                        {item.categoryName ?? "Uncategorised"}
                      </p>
                    </div>
                    <Badge variant="success">Primary</Badge>
                  </div>

                  <div className="mt-3 flex h-16 items-center justify-center rounded-lg border border-border/70 bg-white px-3 py-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={labelSvgUrl(item.barcode)}
                      alt={`Primary barcode ${item.barcode}`}
                      loading="lazy"
                      className="max-h-12 w-auto max-w-full"
                    />
                  </div>

                  <p className="mt-2.5 truncate text-center font-mono text-[11px] font-semibold text-foreground">
                    {item.barcode}
                  </p>

                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-[11px]">
                    <span className="truncate text-muted">
                      <span className="font-semibold text-foreground">
                        {formatMoney(item.price)}
                      </span>{" "}
                      · {item.stock} in stock
                    </span>
                    <span className="shrink-0 font-semibold text-primary group-hover:underline">
                      View labels →
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
