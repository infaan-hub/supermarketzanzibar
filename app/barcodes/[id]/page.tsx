// Product Barcode Detail (`/barcodes/[id]`).
//
// View every barcode registered for one product — the primary product label
// plus the per-unit stock labels generated on Add Stock — with preview and
// print actions.

"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SkeletonText } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { fetchProductDetail } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import type { ProductDetail } from "@/types/api";

export default function ProductBarcodeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const detail = await fetchProductDetail(id);
        if (!cancelled) setProduct(detail);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load product.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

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

  if (error || !product) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-6">
        <h1 className="font-display text-2xl font-bold">Product Barcodes</h1>
        <EmptyState
          title="Unable to load product"
          description={error ?? "Product not found."}
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => router.push("/barcodes")}
        >
          Back to Barcode List
        </Button>
      </div>
    );
  }

  const labels = product.barcodes ?? [];

  const openPreview = (barcode: string) => {
    window.open(
      `/api/barcodes/label?value=${encodeURIComponent(barcode)}&format=svg&height=12&scale=2`,
      "_blank",
    );
  };

  const downloadLabel = (barcode: string) => {
    const anchor = document.createElement("a");
    anchor.href = `/api/barcodes/label?value=${encodeURIComponent(barcode)}&format=svg&download=1`;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/barcodes" className="text-sm font-medium text-primary hover:underline">
          ← All Barcodes
        </Link>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => router.push("/barcodes")}
        >
          Back to Barcode List
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{product.name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                Primary barcode
              </p>
            </div>
            {product.barcode && (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-subtle px-3 py-2">
                <Badge variant="success">Primary</Badge>
                <span className="font-mono font-semibold text-foreground">
                  {product.barcode}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-4 text-sm text-muted">
            <span>
              Price:{" "}
              <span className="font-semibold text-foreground">
                {formatMoney(Number(product.price))}
              </span>
            </span>
            <span>
              Stock:{" "}
              <span className="font-semibold text-foreground">
                {product.quantity}
              </span>
            </span>
            {product.category?.name && (
              <span>
                Category:{" "}
                <span className="font-semibold text-foreground">
                  {product.category.name}
                </span>
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Registered Barcodes ({labels.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {labels.length === 0 ? (
            <EmptyState
              title="No barcodes"
              description="Register products on the Stock page to generate Code 128 labels."
            />
          ) : (
            <div className="grid gap-2.5">
              {labels.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-foreground truncate">
                      {b.barcode}
                    </p>
                    {b.isPrimary && <Badge variant="success">Primary</Badge>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => openPreview(b.barcode)}
                    >
                      Preview
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => downloadLabel(b.barcode)}
                    >
                      Print / PDF
                    </Button>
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
