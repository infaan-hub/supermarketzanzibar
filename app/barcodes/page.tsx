// Product Barcode Viewer (`/barcodes`).
//
// One premium card per product showing only its primary Code 128 barcode.
// Tapping a product opens `/barcodes/[id]` with every stock-unit barcode.
// Each card also offers a one-click PDF containing all of that product's labels.

"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { ArrowRightIcon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonText } from "@/components/ui/skeleton";
import { useAuth } from "@/components/auth/auth-provider";
import { isAdminRole, isManagerOnlyRole, isMarketMasterRole, portalHref } from "@/lib/auth/roles";
import { fetchAllBarcodes } from "@/lib/api";
import { SupermarketScopeSelect } from "@/components/admin/supermarket-scope-select";
import { SupermarketSummary } from "@/components/admin/supermarket-summary";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { formatMoney } from "@/lib/format";
import type { BulkBarcodeItem } from "@/types/api";

function labelSvgUrl(barcode: string): string {
  return `/api/barcodes/label?value=${encodeURIComponent(barcode)}&format=svg&height=11&scale=2`;
}

function allBarcodesPdfUrl(productId: string): string {
  return `/api/barcodes/label/pdf/all?productId=${encodeURIComponent(productId)}`;
}

function safeFilename(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 40) || "product";
}

export default function BarcodesStudioPage() {
  const { user } = useAuth();
  const isViewOnly = isAdminRole(user?.role);
  const { supermarketId: scopeSupermarketId } = useSupermarketScope();
  const scopedSupermarketId =
    isViewOnly && scopeSupermarketId !== "all"
      ? scopeSupermarketId
      : (isMarketMasterRole(user?.role) || isManagerOnlyRole(user?.role))
        ? (user?.supermarket_id ?? undefined)
        : undefined;
  const [items, setItems] = useState<BulkBarcodeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingProductId, setDownloadingProductId] = useState<string | null>(
    null,
  );
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const res = await fetchAllBarcodes(scopedSupermarketId);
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
  }, [scopedSupermarketId]);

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

  const downloadAllBarcodes = async (item: BulkBarcodeItem) => {
    setDownloadError(null);
    setDownloadingProductId(item.productId);
    try {
      const response = await fetch(allBarcodesPdfUrl(item.productId));
      if (!response.ok) {
        let detail = "Unable to generate the barcode PDF.";
        try {
          const body = (await response.json()) as { detail?: string };
          if (body.detail) detail = body.detail;
        } catch {
          // Keep the generic message when the error body is not JSON.
        }
        throw new Error(detail);
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `barcodes-${safeFilename(item.productName)}.pdf`;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      setDownloadError(
        err instanceof Error
          ? err.message
          : "Unable to generate the barcode PDF.",
      );
    } finally {
      setDownloadingProductId(null);
    }
  };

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
      <SupermarketScopeSelect />
      <SupermarketBrand />
      <SupermarketSummary />

      <PageHeader
        title="Product Barcodes"
        description={
          isViewOnly
            ? `Viewing the primary Code 128 barcode for ${primaryItems.length} products across the store (View-Only mode). Tap a product to see its stock barcodes.`
            : "Each card shows a product's primary Code 128 barcode. Tap a product to view its stock barcodes, or use All barcodes to download every label in one A4 PDF (16 labels per page)."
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
          {downloadError && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger">
              <span>{downloadError}</span>
              <button
                type="button"
                onClick={() => setDownloadError(null)}
                className="shrink-0 font-semibold underline underline-offset-2"
              >
                Dismiss
              </button>
            </div>
          )}

          {filtered.length === 0 ? (
            <EmptyState
              title="No product barcodes found"
              description="Register products on the Stock page to generate Code 128 labels."
            />
          ) : (
            <div className="grid max-h-[720px] grid-cols-1 gap-3 overflow-auto sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className="group relative flex flex-col rounded-xl border border-border bg-gradient-to-br from-surface-subtle to-background p-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
                >
                  <Link
                    href={portalHref(user?.role, `/barcodes/${item.productId}`)}
                    aria-label={`View all barcodes for ${item.productName}`}
                    className="absolute inset-0 z-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60"
                  />

                  <div className="pointer-events-none relative z-10 flex items-start justify-between gap-2">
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

                  {item.supermarket && (
                    <p className="pointer-events-none relative z-10 mt-1.5 flex items-center gap-1.5 text-[10px] text-muted">
                      {item.supermarket.image_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.supermarket.image_url}
                          alt=""
                          className="h-4 w-4 shrink-0 rounded-full object-cover"
                        />
                      )}
                      <span className="truncate">
                        {item.supermarket.name} · {item.supermarket.location} ·{" "}
                        {item.supermarket.phone}
                      </span>
                    </p>
                  )}

                  <div className="pointer-events-none relative z-10 mt-3 flex h-16 items-center justify-center rounded-lg border border-border/70 bg-white px-3 py-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={labelSvgUrl(item.barcode)}
                      alt={`Primary barcode ${item.barcode}`}
                      loading="lazy"
                      className="max-h-12 w-auto max-w-full"
                    />
                  </div>

                  <p className="pointer-events-none relative z-10 mt-2.5 truncate text-center font-mono text-[11px] font-semibold text-foreground">
                    {item.barcode}
                  </p>

                  <div className="relative z-10 mt-2.5 flex items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-[11px]">
                    <span className="pointer-events-none truncate text-muted">
                      <span className="font-semibold text-foreground">
                        {formatMoney(item.price)}
                      </span>{" "}
                      · {item.stock} in stock
                    </span>
                    <span className="pointer-events-none flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void downloadAllBarcodes(item)}
                        disabled={downloadingProductId === item.productId}
                        aria-label={`Download all barcodes for ${item.productName} as one A4 PDF`}
                        title="Download every barcode for this product as one A4 PDF (16 labels per page)"
                        className="pointer-events-auto font-semibold text-primary underline decoration-primary/60 underline-offset-2 transition-colors hover:text-primary-hover disabled:cursor-wait disabled:opacity-60"
                      >
                        {downloadingProductId === item.productId
                          ? "Preparing…"
                          : "All barcodes"}
                      </button>
                      <span
                        className="pointer-events-none text-muted"
                        aria-hidden="true"
                      >
                        ·
                      </span>
                      <span className="pointer-events-none font-semibold text-primary group-hover:underline">
                        View <ArrowRightIcon className="h-3 w-3" />
                      </span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
