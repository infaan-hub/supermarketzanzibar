// Market POS · PreOrder payment.
//
// Opened after the cashier confirms a customer order. The customer order has
// already reserved stock, so this screen only collects payment and completes
// the sale. The ordered products are shown before the payment is confirmed.

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonText } from "@/components/ui/skeleton";
import { MarketPosPaymentMethodPicker } from "@/components/pos/market-pos-payment-methods";
import { confirmPosPreorderPayment, fetchSaleDetail } from "@/lib/api";
import {
  formatBusinessDateTime,
  formatMoney,
  paymentMethodLabel,
  paymentStatusLabel,
  saleStatusTone,
  statusLabel,
} from "@/lib/format";
import type { MarketPosPaymentMethod } from "@/hooks/useMarketPosCart";
import type { SaleDetail } from "@/types/api";

const METHODS: MarketPosPaymentMethod[] = [
  "cash",
  "mobile_money",
  "card",
  "bank_transfer",
];

function isPaymentMethod(value: string): value is MarketPosPaymentMethod {
  return METHODS.includes(value as MarketPosPaymentMethod);
}

export default function MarketPosPreorderPaymentPage() {
  const router = useRouter();
  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [paymentMethod, setPaymentMethod] =
    useState<MarketPosPaymentMethod>("cash");
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const orderId = new URLSearchParams(window.location.search).get("id");

    if (!orderId) {
      setError("No order was selected. Open an order from the preorder list.");
      setLoading(false);
      return;
    }

    setLoading(true);
    fetchSaleDetail(orderId)
      .then((detail) => {
        if (cancelled) return;
        setSale(detail);
        const method = detail.payment?.paymentMethod ?? detail.paymentMethod;
        if (isPaymentMethod(method)) setPaymentMethod(method);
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
  }, []);

  const handlePay = async () => {
    if (!sale || paying) return;
    setPaying(true);
    setError(null);
    try {
      await confirmPosPreorderPayment(sale.id, paymentMethod);
      router.push(
        `/manager/pos/preorder/receipt?id=${encodeURIComponent(sale.id)}`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to confirm this payment.",
      );
      setPaying(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1120px] space-y-4">
        <SkeletonText lines={2} className="w-1/3" />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-[26px] border border-white/[0.08] bg-[#2a2a2e] p-6">
            <SkeletonText lines={7} />
          </div>
          <div className="rounded-[26px] border border-white/[0.08] bg-[#2a2a2e] p-6">
            <SkeletonText lines={5} />
          </div>
        </div>
      </div>
    );
  }

  if (!sale) {
    return (
      <div className="mx-auto w-full max-w-[860px] space-y-5">
        <h1 className="font-display text-2xl font-bold text-white">
          Collect payment
        </h1>
        <EmptyState
          title="Order unavailable"
          description={error ?? "Open an order from the preorder list first."}
          action={
            <Link href="/manager/pos/preorder">
              <Button variant="secondary">Back to orders</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const isCancelled = sale.status === "cancelled" || sale.status === "canceled";
  const isCompleted = sale.status === "completed" || sale.status === "delivered";
  const paymentStatus =
    sale.payment?.status ?? (sale.paymentConfirmed ? "confirmed" : "pending");
  const taxable = sale.subtotal - sale.discount;
  const taxRatePercent =
    taxable > 0
      ? Number(((sale.taxAmount / taxable) * 100).toFixed(2))
      : 0;
  const deliveryFee = Math.max(
    0,
    sale.grandTotal - (sale.subtotal - sale.discount + sale.taxAmount),
  );

  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#ffb74d]">
            Market POS · PreOrder
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Collect payment
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            Review the ordered products, choose the payment method, and confirm.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/manager/pos/preorder/${encodeURIComponent(sale.id)}`}>
            <Button size="sm" variant="ghost">
              Back to order
            </Button>
          </Link>
          <Link href="/manager/pos/preorder">
            <Button size="sm" variant="secondary">
              All orders
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="rounded-[26px] border border-white/[0.08] bg-[#2a2a2e] shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-dashed border-white/10 p-5 sm:p-6">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#ffcf85]">
                Cart / Order ID
              </p>
              <p className="font-display text-2xl font-bold text-white">
                #{sale.id}
              </p>
              <p className="mt-1 text-xs text-muted">
                {sale.customerFullName || "Customer"} ·{" "}
                {formatBusinessDateTime(sale.createdAt)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={saleStatusTone(sale.status)}>
                {statusLabel(sale.status)}
              </Badge>
              <Badge variant={saleStatusTone(paymentStatus)}>
                {paymentStatusLabel(paymentStatus)}
              </Badge>
            </div>
          </div>

          <div className="space-y-2.5 p-5 sm:p-6">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
              <span>Ordered products</span>
              <span>
                {sale.items.length} line{sale.items.length === 1 ? "" : "s"}
              </span>
            </div>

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

            <div className="mt-3 space-y-1.5 border-t border-dashed border-white/10 pt-3 text-sm">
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
            </div>
          </div>
        </div>

        <div className="space-y-4 lg:sticky lg:top-4 lg:h-fit">
          <div className="rounded-[26px] border border-white/[0.08] bg-[#2a2a2e] p-5 shadow-card sm:p-6">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">Payment method</p>
              <p className="text-[11px] text-muted">
                Current: {paymentMethodLabel(paymentMethod)}
              </p>
            </div>

            <div className="mt-3">
              <MarketPosPaymentMethodPicker
                value={paymentMethod}
                onChange={setPaymentMethod}
                disabled={paying || isCompleted || isCancelled}
                accent="amber"
              />
            </div>

            <div className="mt-4 flex items-end justify-between rounded-2xl bg-[#ffb74d]/10 px-4 py-3">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#ffcf85]">
                Amount due
              </span>
              <span className="font-display text-2xl font-bold tabular-nums text-white">
                {formatMoney(sale.grandTotal)}
              </span>
            </div>

            <div className="mt-3 rounded-2xl border border-white/[0.06] bg-[#232327] px-4 py-3 text-[11px] text-muted">
              <div className="flex justify-between">
                <span>Control number</span>
                <span className="font-mono text-foreground">
                  {sale.payment?.controlNumber ?? "—"}
                </span>
              </div>
              <div className="mt-1 flex justify-between">
                <span>Customer</span>
                <span className="max-w-[60%] truncate text-right text-foreground">
                  {sale.customerFullName || "Customer"}
                </span>
              </div>
            </div>

            {error ? (
              <p
                role="alert"
                className="mt-3 rounded-2xl border border-danger/25 bg-danger/10 px-4 py-2.5 text-xs font-medium text-[#ff9a97]"
              >
                {error}
              </p>
            ) : null}

            {isCompleted ? (
              <Link
                href={`/manager/pos/preorder/receipt?id=${encodeURIComponent(sale.id)}`}
                className="mt-4 block"
              >
                <Button className="w-full" size="lg">
                  View receipt
                </Button>
              </Link>
            ) : (
              <Button
                className="mt-4 w-full"
                size="lg"
                isLoading={paying}
                disabled={isCancelled}
                onClick={() => void handlePay()}
              >
                {isCancelled
                  ? "Order cancelled"
                  : `Confirm payment · ${formatMoney(sale.grandTotal)}`}
              </Button>
            )}

            <p className="mt-2 text-center text-[11px] text-muted">
              Payment is confirmed once. The receipt opens automatically.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

