// Market POS · Customer preorders.
//
// Lists customer orders that reserved stock from the storefront. Each card
// opens the premium Cart / Order ID ticket where the cashier confirms the
// order and collects payment.

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { SkeletonText } from "@/components/ui/skeleton";
import { fetchPosPreorders } from "@/lib/api";
import {
  formatBusinessDateTime,
  formatMoney,
  paymentMethodLabel,
  paymentStatusLabel,
  saleStatusTone,
  statusLabel,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PosPreorderRecord, PosPreordersResponse } from "@/types/api";

const FILTERS = [
  { value: "all", label: "All orders" },
  { value: "pending", label: "Pending" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
] as const;

type FilterValue = (typeof FILTERS)[number]["value"];

function matchesStatus(status: string, filter: FilterValue): boolean {
  if (filter === "all") return true;
  if (filter === "pending") {
    return ["pending", "pending_payment", "processing"].includes(status);
  }
  if (filter === "completed") {
    return ["completed", "delivered"].includes(status);
  }
  return status === "cancelled" || status === "canceled";
}

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
    >
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

export default function MarketPosPreorderPage() {
  const [data, setData] = useState<PosPreordersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterValue>("all");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchPosPreorders();
      setData(response);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load customer orders.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const orders = useMemo(() => data?.orders ?? [], [data]);
  const summary = data?.summary ?? {
    total: 0,
    pending: 0,
    completed: 0,
    cancelled: 0,
  };

  const visibleOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (!matchesStatus(order.status, filter)) return false;
      if (!query) return true;
      const haystack = [
        order.orderNumber,
        order.id,
        order.customerName,
        order.customerPhone,
        order.customerEmail,
        order.controlNumber ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [filter, orders, search]);

  return (
    <div className="mx-auto w-full max-w-[1220px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#ffb74d]">
            Market POS · PreOrder
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Customer orders
          </h1>
          <p className="max-w-2xl text-xs text-muted sm:text-sm">
            Open a reserved cart, confirm the order, and collect payment at the
            counter.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/market/pos">
            <Button size="sm" variant="ghost">
              POS home
            </Button>
          </Link>
          <Button
            size="sm"
            variant="secondary"
            isLoading={loading}
            onClick={() => void load()}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Pending", value: summary.pending, tone: "text-[#ffcf85]" },
          { label: "Completed", value: summary.completed, tone: "text-[#7ed784]" },
          { label: "Cancelled", value: summary.cancelled, tone: "text-[#ff9a97]" },
          { label: "All orders", value: summary.total, tone: "text-white" },
        ].map((tile) => (
          <div
            key={tile.label}
            className="rounded-2xl border border-white/[0.07] bg-[#232327] px-4 py-3"
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              {tile.label}
            </p>
            <p
              className={cn(
                "mt-1 font-display text-2xl font-bold tabular-nums",
                tile.tone,
              )}
            >
              {tile.value}
            </p>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3 rounded-[24px] border border-white/[0.07] bg-[#2a2a2e] p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setFilter(option.value)}
              aria-pressed={filter === option.value}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                filter === option.value
                  ? "bg-[#ffb74d] text-[#241a08]"
                  : "text-muted hover:bg-white/[0.06] hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search order, customer, phone, control…"
          className="sm:max-w-xs"
          aria-label="Search customer orders"
        />
      </div>

      {loading && orders.length === 0 ? (
        <div className="space-y-3">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="rounded-[24px] border border-white/[0.07] bg-[#2a2a2e] p-5"
            >
              <SkeletonText lines={3} />
            </div>
          ))}
        </div>
      ) : error ? (
        <EmptyState
          title="Unable to load orders"
          description={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Try again
            </Button>
          }
        />
      ) : visibleOrders.length === 0 ? (
        <EmptyState
          title={orders.length === 0 ? "No customer orders yet" : "No matching orders"}
          description={
            orders.length === 0
              ? "Customer storefront orders appear here as soon as they are placed."
              : "Try a different search term or status filter."
          }
          action={
            orders.length > 0 ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {visibleOrders.map((order) => (
            <PreorderCard key={order.id} order={order} />
          ))}
        </div>
      )}
    </div>
  );
}

function PreorderCard({ order }: { order: PosPreorderRecord }) {
  return (
    <Link
      href={`/market/pos/preorder/${encodeURIComponent(order.id)}`}
      className="group block rounded-[24px] border border-white/[0.07] bg-[#2a2a2e] p-4 shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:border-[#ffb74d]/35 hover:shadow-[0_16px_36px_rgba(0,0,0,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffb74d]/45 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-display text-lg font-bold text-white">
              {order.orderNumber}
            </p>
            <Badge variant={saleStatusTone(order.status)}>
              {statusLabel(order.status)}
            </Badge>
            <Badge variant={saleStatusTone(order.paymentStatus)}>
              {paymentStatusLabel(order.paymentStatus)}
            </Badge>
          </div>
          <p className="mt-1 truncate text-sm font-medium text-foreground">
            {order.customerName}
          </p>
          <p className="truncate text-[11px] text-muted">
            {[order.customerPhone, order.customerEmail]
              .filter(Boolean)
              .join(" · ") || "No contact details"}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <p className="font-display text-xl font-bold tabular-nums text-white">
            {formatMoney(order.grandTotal)}
          </p>
          <p className="text-[11px] text-muted">
            {formatBusinessDateTime(order.createdAt)}
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-[11px] text-muted">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            {order.itemsCount} item{order.itemsCount === 1 ? "" : "s"}
          </span>
          <span className="h-1 w-1 rounded-full bg-white/20" />
          <span>{paymentMethodLabel(order.paymentMethod)}</span>
          {order.controlNumber ? (
            <>
              <span className="h-1 w-1 rounded-full bg-white/20" />
              <span className="font-mono">{order.controlNumber}</span>
            </>
          ) : null}
        </div>
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#ffcf85]">
          Open order
          <ArrowIcon />
        </span>
      </div>
    </Link>
  );
}
