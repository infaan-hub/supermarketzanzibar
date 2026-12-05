// Market POS · PreOrder detail.
//
// A premium ticket for one customer order. Confirming it moves the order into
// processing and opens the payment screen; completed orders link to the receipt.

"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonText } from "@/components/ui/skeleton";
import { confirmPosPreorder, fetchSaleDetail } from "@/lib/api";
import {
  formatBusinessDateTime,
  formatMoney,
  paymentMethodLabel,
  paymentStatusLabel,
  saleStatusTone,
  statusLabel,
} from "@/lib/format";
import type { SaleDetail } from "@/types/api";

function ReceiptIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-6 w-6"
    >
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </svg>
  );
}

export default function MarketPosPreorderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchSaleDetail(id)
      .then((detail) => {
        if (!cancelled) setSale(detail);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to load this order.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleConfirm = async () => {
    if (!sale || confirming) return;
    setConfirming(true);
    setActionError(null);
    try {
      await confirmPosPreorder(sale.id);
      router.push(
        `/manager/pos/preorder/payment?id=${encodeURIComponent(sale.id)}`,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Unable to confirm this order.",
      );
      setConfirming(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[860px] space-y-4">
        <SkeletonText lines={2} className="w-1/3" />
        <div className="rounded-[28px] border border-white/[0.08] bg-[#2a2a2e] p-6">
          <SkeletonText lines={9} />
        </div>
      </div>
    );
  }

  if (error || !sale) {
    return (
      <div className="mx-auto w-full max-w-[860px] space-y-5">
        <h1 className="font-display text-2xl font-bold text-white">
          Cart / Order
        </h1>
        <EmptyState
          title="Order unavailable"
          description={error ?? "This order could not be found."}
          action={
            <Link href="/manager/pos/preorder">
              <Button variant="secondary">Back to orders</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const taxable = sale.subtotal - sale.discount;
  const taxRatePercent =
    taxable > 0
      ? Number(((sale.taxAmount / taxable) * 100).toFixed(2))
      : 0;
  const deliveryFee = Math.max(
    0,
    sale.grandTotal - (sale.subtotal - sale.discount + sale.taxAmount),
  );
  const isCancelled = sale.status === "cancelled" || sale.status === "canceled";
  const isCompleted = sale.status === "completed" || sale.status === "delivered";
  const paymentStatus =
    sale.payment?.status ?? (sale.paymentConfirmed ? "confirmed" : "pending");
  const controlNumber = sale.payment?.controlNumber ?? "—";

  return (
    <div className="mx-auto w-full max-w-[860px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#ffb74d]">
            Market POS · PreOrder
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Cart / Order
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            Confirm the reserved cart, then collect payment on the next screen.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/manager/pos/preorder">
            <Button size="sm" variant="ghost">
              Back to orders
            </Button>
          </Link>
          <Link href="/manager/pos">
            <Button size="sm" variant="secondary">
              POS home
            </Button>
          </Link>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#2a2a2e] shadow-card">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-[#ffb74d]/16 via-[#ffb74d]/4 to-transparent" />

        <div className="relative flex flex-wrap items-start justify-between gap-4 border-b border-dashed border-white/10 p-5 sm:p-6">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#ffb74d] text-[#241a08] shadow-[0_10px_28px_rgba(255,183,77,0.25)]">
              <ReceiptIcon />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#ffcf85]">
                Customer preorder
              </p>
              <p className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
                Cart / Order ID:{" "}
                <span className="text-[#ffb74d]">#{sale.id}</span>
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge variant={saleStatusTone(sale.status)}>
                  {statusLabel(sale.status)}
                </Badge>
                <Badge variant={saleStatusTone(paymentStatus)}>
                  {paymentStatusLabel(paymentStatus)}
                </Badge>
                <span className="text-[11px] text-muted">
                  {formatBusinessDateTime(sale.createdAt)}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-[#232327] px-4 py-3 text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              Order total
            </p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-white">
              {formatMoney(sale.grandTotal)}
            </p>
            <p className="text-[11px] text-muted">
              {paymentMethodLabel(sale.paymentMethod)}
            </p>
          </div>
        </div>

        <div className="grid gap-3 border-b border-dashed border-white/10 p-5 text-sm sm:grid-cols-2 sm:p-6">
          <div className="rounded-2xl border border-white/[0.06] bg-[#232327] px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              Customer
            </p>
            <p className="mt-1 truncate font-semibold text-foreground">
              {sale.customerFullName || "Customer"}
            </p>
            <p className="truncate text-xs text-muted">
              {[sale.customerPhone, sale.customerEmail]
                .filter(Boolean)
                .join(" · ") || "No contact details"}
            </p>
          </div>
          <div className="rounded-2xl border border-white/[0.06] bg-[#232327] px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              Control number
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-foreground">
              {controlNumber}
            </p>
            <p className="truncate text-xs text-muted">
              {sale.deliveryLocation || sale.customerAddress || "Store pickup"}
            </p>
          </div>
        </div>

        <div className="space-y-3 p-5 sm:p-6">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
            <span>Ordered products</span>
            <span>{sale.items.length} line{sale.items.length === 1 ? "" : "s"}</span>
          </div>

          <div className="space-y-2.5">
            {sale.items.map((item) => (
              <div
                key={item.id ?? item.productId}
                className="flex items-start justify-between gap-3 border-b border-dashed border-white/[0.07] pb-2.5 last:border-0 last:pb-0"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="mt-0.5 inline-flex shrink-0 items-center rounded-full bg-[#ffb74d]/15 px-2 py-0.5 text-[10px] font-bold text-[#ffcf85]">
                    ×{item.quantity}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {item.productName}
                    </p>
                    <p className="text-[11px] text-muted">
                      {formatMoney(item.price)} each
                      {item.barcode ? ` · ${item.barcode}` : ""}
                    </p>
                  </div>
                </div>
                <p className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                  {formatMoney(item.lineTotal)}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-1.5 border-t border-dashed border-white/10 pt-4 text-sm">
            <div className="flex justify-between text-muted">
              <span>Subtotal</span>
              <span className="tabular-nums text-foreground">
                {formatMoney(sale.subtotal)}
              </span>
            </div>
            {sale.discount > 0 ? (
              <div className="flex justify-between text-muted">
                <span>Discount</span>
                <span className="tabular-nums text-foreground">
                  −{formatMoney(sale.discount)}
                </span>
              </div>
            ) : null}
            <div className="flex justify-between text-muted">
              <span>Tax ({taxRatePercent}%)</span>
              <span className="tabular-nums text-foreground">
                {formatMoney(sale.taxAmount)}
              </span>
            </div>
            {deliveryFee > 0 ? (
              <div className="flex justify-between text-muted">
                <span>Delivery</span>
                <span className="tabular-nums text-foreground">
                  {formatMoney(deliveryFee)}
                </span>
              </div>
            ) : null}
            <div className="mt-2 flex items-end justify-between rounded-2xl bg-[#ffb74d]/10 px-4 py-3">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#ffcf85]">
                Amount due
              </span>
              <span className="font-display text-2xl font-bold tabular-nums text-white">
                {formatMoney(sale.grandTotal)}
              </span>
            </div>
          </div>

          {actionError ? (
            <p
              role="alert"
              className="rounded-2xl border border-danger/25 bg-danger/10 px-4 py-2.5 text-xs font-medium text-[#ff9a97]"
            >
              {actionError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-4">
            <p className="max-w-md text-[11px] text-muted">
              Stock was reserved when this order was placed. The unit labels are
              marked sold at reservation and again at payment.
            </p>
            {isCompleted ? (
              <Link
                href={`/manager/pos/preorder/receipt?id=${encodeURIComponent(sale.id)}`}
              >
                <Button>View receipt</Button>
              </Link>
            ) : isCancelled ? (
              <Button disabled variant="secondary">
                Order cancelled
              </Button>
            ) : (
              <Button
                size="lg"
                isLoading={confirming}
                onClick={() => void handleConfirm()}
              >
                Confirm order · take payment
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

