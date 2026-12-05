// Product Barcode Viewer (`/barcodes`).
//
// Browse the registered Code 128 product and unit barcode labels across the
// store. Each added stock unit receives its own unique barcode.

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
import type { BulkBarcodeItem } from "@/types/api";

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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.productName.toLowerCase().includes(q) ||
        i.barcode.toLowerCase().includes(q) ||
        (i.categoryName ?? "").toLowerCase().includes(q),
    );
  }, [items, search]);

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
            ? `Viewing all ${items.length} registered Code 128 product and unit barcode labels across the store (View-Only mode).`
            : "Browse all registered Code 128 product and unit barcode labels. Each added stock unit receives its own unique barcode."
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
          <CardTitle>Barcode Labels ({filtered.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <EmptyState
              title="No barcodes found"
              description="Register products on the Stock page to generate Code 128 labels."
            />
          ) : (
            <div className="grid max-h-[720px] grid-cols-1 gap-2.5 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((item) => (
                <Link
                  key={item.id}
                  href={portalHref(user?.role, `/barcodes/${item.productId}`)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-surface-subtle"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">
                      {item.productName}
                    </p>
                    <div className="flex items-center gap-1.5 text-xs text-muted">
                      <span className="font-mono">{item.barcode}</span>
                      {item.isPrimary && <Badge variant="success">Primary</Badge>}
                    </div>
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
