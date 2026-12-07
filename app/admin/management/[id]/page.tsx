// Admin per-supermarket management hub (`/admin/management/:id`).
//
// Shows one supermarket's own figures and its management sections:
// products (add product + stock), categories, staff roster, and stock
// movements. Everything here is scoped to this supermarket only.

"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SkeletonText } from "@/components/ui/skeleton";
import { SupermarketGateway } from "@/components/supermarkets/supermarket-gateway";
import {
  ArrowRightIcon,
  BarcodeIcon,
  ClipboardCheckIcon,
  ReceiptIcon,
  SupermarketLogoIcon,
} from "@/components/ui/icons";
import { fetchSupermarket, fetchSupermarketsSummary } from "@/lib/api";
import { formatCount, formatMoney } from "@/lib/format";
import type {
  Supermarket,
  SupermarketSummaryRow,
} from "@/types/api";
import { ManagementStoreHeader } from "../management-header";

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-[#242429] p-3.5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
        {label}
      </p>
      <p className="mt-1.5 font-display text-xl font-bold leading-none tabular-nums text-white">
        {value}
      </p>
    </div>
  );
}

function SectionCard({
  title,
  description,
  href,
  actionLabel,
  icon,
}: {
  title: string;
  description: string;
  href: string;
  actionLabel: string;
  icon: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-subtle text-muted">
            {icon}
          </span>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted">{description}</p>
        <Link href={href}>
          <Button size="sm" variant="secondary">
            {actionLabel}
            <ArrowRightIcon className="ml-1.5 h-3.5 w-3.5" />
          </Button>
        </Link>
      </CardContent>
    </Card>
  );
}

export default function AdminManagementStorePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [supermarket, setSupermarket] = useState<Supermarket | null>(null);
  const [row, setRow] = useState<SupermarketSummaryRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [detail, summary] = await Promise.all([
          fetchSupermarket(id),
          fetchSupermarketsSummary().catch(() => null),
        ]);
        if (cancelled) return;
        setSupermarket(detail.supermarket);
        setRow(
          summary?.supermarkets.find((entry) => entry.id === id) ?? null,
        );
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load this supermarket.",
          );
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
      <div className="mx-auto w-full max-w-[1200px] space-y-6">
        <SkeletonText lines={6} />
      </div>
    );
  }

  if (error || !supermarket) {
    return (
      <div className="mx-auto w-full max-w-[1200px] space-y-6">
        <PageHeader
          title="Supermarket management"
          description="This supermarket could not be loaded."
        />
        <EmptyState
          title="Supermarket not found"
          description={error ?? "This supermarket does not exist."}
          action={
            <Link href="/admin/management">
              <Button>Back to all supermarkets</Button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
      <ManagementStoreHeader supermarket={supermarket} section="overview" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile
          label="Products"
          value={formatCount(row?.productsCount ?? 0)}
        />
        <StatTile
          label="Confirmed orders"
          value={formatCount(row?.salesOrders ?? 0)}
        />
        <StatTile
          label="Revenue"
          value={formatMoney(row?.salesRevenue ?? 0)}
        />
        <StatTile
          label="Movements in / out"
          value={`${formatCount(row?.movementsIn ?? 0)} / ${formatCount(row?.movementsOut ?? 0)}`}
        />
        <StatTile
          label="Staff seats"
          value={`${supermarket.managersCount}/${supermarket.managerLimit} mgr · ${supermarket.marketmastersCount}/${supermarket.marketmasterLimit} mm`}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <SectionCard
          title="Products"
          description="Add products with opening stock, view this supermarket's catalogue, and add stock to existing products."
          href={`/admin/management/${id}/product`}
          actionLabel="Manage products"
          icon={<SupermarketLogoIcon className="h-4 w-4" />}
        />
        <SectionCard
          title="Categories"
          description="Create and manage the categories used by this supermarket's products."
          href={`/admin/management/${id}/category`}
          actionLabel="Manage categories"
          icon={<ClipboardCheckIcon className="h-4 w-4" />}
        />
        <SectionCard
          title="Staff roster"
          description="Assign this supermarket's managers (max 2) and marketmasters (max 3)."
          href={`/admin/supermarket/${id}`}
          actionLabel="Manage staff"
          icon={<SupermarketLogoIcon className="h-4 w-4" />}
        />
        <SectionCard
          title="Stock movements"
          description="Full stock movement ledger for this supermarket only."
          href={`/admin/management/${id}/stock`}
          actionLabel="View movements"
          icon={<BarcodeIcon className="h-4 w-4" />}
        />
      </div>

      <SupermarketGateway supermarket={supermarket} />

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">
          {supermarket.managersCount}/{supermarket.managerLimit} managers
        </Badge>
        <Badge variant="secondary">
          {supermarket.marketmastersCount}/{supermarket.marketmasterLimit}{" "}
          marketmasters
        </Badge>
        <Link
          href="/admin/sales"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition-colors hover:text-foreground"
        >
          <ReceiptIcon className="h-3.5 w-3.5" />
          Sales across all supermarkets
        </Link>
      </div>
    </div>
  );
}
