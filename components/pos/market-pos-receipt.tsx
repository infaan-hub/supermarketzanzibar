// Shared premium receipt view for the Market POS.
//
// Used by both the in-store barcode checkout and the customer preorder flow.
// The card is intentionally ticket-like: a paid seal, dashed dividers, compact
// line items, and clear totals. Printing hides the navigation actions.

"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ArrowRightIcon, CheckIcon } from "@/components/ui/icons";
import {
  PosHeader,
  PosIconChip,
  PosQuantityBadge,
  PosTotalBar,
} from "@/components/pos/pos-ui";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import {
  formatBusinessDateTime,
  formatMoney,
  paymentMethodLabel,
} from "@/lib/format";

export interface MarketPosReceiptItem {
  productName: string;
  quantity: number;
  price?: number;
  total: number;
}

export interface MarketPosReceiptData {
  saleId: string;
  controlNumber: string;
  customerFullName?: string;
  customerEmail?: string;
  subtotal: number;
  discount?: number;
  taxAmount: number;
  taxRatePercent?: number;
  /** Delivery fee included in the grand total, when applicable. */
  deliveryFee?: number;
  grandTotal: number;
  items: MarketPosReceiptItem[];
  paymentMethod: string;
  paymentStatus?: string;
  createdAt: string;
}

export interface MarketPosReceiptProps {
  receipt: MarketPosReceiptData;
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
  newSaleHref?: string;
  newSaleLabel?: string;
  /** Supermarket assigned to the cashier; branded on the receipt when set. */
  supermarket?: {
    name: string;
    location: string;
    phone: string;
    image_url?: string | null;
  } | null;
}

export function MarketPosReceipt({
  receipt,
  title = "Receipt",
  description = "Payment confirmed. The receipt is ready for printing or sharing.",
  backHref = "/market/pos",
  backLabel = "Back to POS",
  newSaleHref = "/market/pos/camera",
  newSaleLabel = "New sale",
  supermarket,
}: MarketPosReceiptProps) {
  const { settings } = useStoreSettings();
  const taxRate = receipt.taxRatePercent ?? settings.taxRatePercent;
  const discount = Number(receipt.discount ?? 0);
  const deliveryFee = Number(receipt.deliveryFee ?? 0);
  const customer = receipt.customerFullName?.trim() || "Walk-in Customer";

  return (
    <div className="mx-auto w-full max-w-[780px] space-y-5">
      <PosHeader
        eyebrow="Market POS"
        title={title}
        description={description}
        className="print:hidden"
        actions={
          <>
            <Link href={backHref}>
              <Button size="sm" variant="secondary">
                {backLabel}
              </Button>
            </Link>
            <Button size="sm" variant="secondary" onClick={() => window.print()}>
              Print
            </Button>
            <Link href={newSaleHref}>
              <Button size="sm">{newSaleLabel}</Button>
            </Link>
          </>
        }
      />

      <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#2a2a2e] print:border-0">
        <div className="flex items-start gap-4 border-b border-dashed border-white/10 p-5 sm:p-6">
          {supermarket?.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={supermarket.image_url}
              alt=""
              className="h-12 w-12 shrink-0 rounded-xl object-cover"
            />
          ) : (
            <PosIconChip className="h-12 w-12">
              <CheckIcon className="h-6 w-6" />
            </PosIconChip>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-display text-lg font-semibold text-white sm:text-xl">
                Payment received
              </p>
              <span className="rounded-md bg-[#4CAF50]/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7ed784]">
                Paid
              </span>
            </div>
            <p className="mt-1 text-sm text-muted">
              {supermarket ? supermarket.name : settings.storeName} · Order{" "}
              <span className="font-semibold text-foreground">
                #{receipt.saleId}
              </span>
            </p>
            <p className="mt-0.5 text-xs text-muted">
              {supermarket
                ? [supermarket.location, supermarket.phone]
                    .filter(Boolean)
                    .join(" · ")
                : settings.storeAddress}
            </p>
          </div>
        </div>

        <div className="grid gap-3 border-b border-dashed border-white/10 p-5 text-sm sm:grid-cols-2 sm:p-6">
          <div className="rounded-xl border border-white/[0.06] bg-[#232327] px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              Control number
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-foreground">
              {receipt.controlNumber}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.06] bg-[#232327] px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              Payment
            </p>
            <p className="mt-1 font-semibold text-foreground">
              {paymentMethodLabel(receipt.paymentMethod)}
              <span className="ml-2 text-xs font-medium text-[#7ed784]">
                {receipt.paymentStatus === "confirmed"
                  ? "Confirmed"
                  : receipt.paymentStatus === "pending"
                    ? "Pending"
                    : "Completed"}
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.06] bg-[#232327] px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              Customer
            </p>
            <p className="mt-1 truncate font-semibold text-foreground">
              {customer}
            </p>
            {receipt.customerEmail ? (
              <p className="truncate text-xs text-muted">
                {receipt.customerEmail}
              </p>
            ) : null}
          </div>
          <div className="rounded-xl border border-white/[0.06] bg-[#232327] px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              Date
            </p>
            <p className="mt-1 font-semibold text-foreground">
              {formatBusinessDateTime(receipt.createdAt)}
            </p>
          </div>
        </div>

        <div className="space-y-3 p-5 sm:p-6">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
            <span>Item</span>
            <span>Amount</span>
          </div>

          <div className="space-y-2.5">
            {receipt.items.map((item, index) => (
              <div
                key={`${item.productName}-${index}`}
                className="flex items-start justify-between gap-3 border-b border-dashed border-white/[0.07] pb-2.5 last:border-0 last:pb-0"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <PosQuantityBadge quantity={item.quantity} className="mt-0.5" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {item.productName}
                    </p>
                    {item.price !== undefined ? (
                      <p className="text-[11px] text-muted">
                        {formatMoney(item.price)} each
                      </p>
                    ) : null}
                  </div>
                </div>
                <p className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                  {formatMoney(item.total)}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-1.5 border-t border-dashed border-white/10 pt-4 text-sm">
            <div className="flex justify-between text-muted">
              <span>Subtotal</span>
              <span className="tabular-nums text-foreground">
                {formatMoney(receipt.subtotal)}
              </span>
            </div>
            {discount > 0 ? (
              <div className="flex justify-between text-muted">
                <span>Discount</span>
                <span className="tabular-nums text-foreground">
                  −{formatMoney(discount)}
                </span>
              </div>
            ) : null}
            <div className="flex justify-between text-muted">
              <span>Tax ({taxRate}%)</span>
              <span className="tabular-nums text-foreground">
                {formatMoney(receipt.taxAmount)}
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
            <PosTotalBar
              label="Total paid"
              value={formatMoney(receipt.grandTotal)}
              className="mt-2"
            />
          </div>

          <p className="pt-2 text-center text-[11px] text-muted">
            {settings.receiptFooter}
          </p>
        </div>
      </div>

      <p className="text-center text-[11px] text-muted print:hidden">
        A permanent copy is available from Sales{" "}
        <ArrowRightIcon className="inline h-3 w-3 align-[-1px]" /> Order #
        {receipt.saleId}.
      </p>
    </div>
  );
}
