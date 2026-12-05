// Market POS · InStore cart.
//
// Every scanned unit is already in the barcode-level cart. This page groups
// scans into compact product cards (`× quantity`), lets the cashier remove a
// label, chooses the payment method, and confirms the server-priced checkout.

"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MarketPosPaymentMethodPicker } from "@/components/pos/market-pos-payment-methods";
import { useMarketPosCart } from "@/hooks/useMarketPosCart";
import { formatMoney } from "@/lib/format";

function TrashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <path d="M4 7h16" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

export default function MarketPosCartPage() {
  const router = useRouter();
  const {
    groups,
    paymentMethod,
    setPaymentMethod,
    checkingOut,
    checkoutError,
    setCheckoutError,
    itemCount,
    baseUnitCount,
    subtotal,
    taxRatePercent,
    taxAmount,
    grandTotal,
    removeScan,
    removeLastProductScan,
    clearScans,
    checkout,
  } = useMarketPosCart();

  const handleConfirm = async () => {
    const receipt = await checkout();
    if (receipt) router.push("/manager/pos/receipt");
  };

  if (itemCount === 0) {
    return (
      <div className="mx-auto w-full max-w-[900px] space-y-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-primary">
            Market POS · InStore
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Cart & payment
          </h1>
        </div>
        <EmptyState
          title="The cart is empty"
          description="Scan at least one stock-unit barcode with the camera, then return here to take payment."
          action={
            <Link href="/manager/pos/camera">
              <Button>Open camera scanner</Button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1220px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-primary">
            Market POS · InStore
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Cart & payment
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            {itemCount} scanned label{itemCount === 1 ? "" : "s"} ·{" "}
            {baseUnitCount} base unit{baseUnitCount === 1 ? "" : "s"} ·{" "}
            {groups.length} product{groups.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              clearScans();
              router.push("/manager/pos/camera");
            }}
            disabled={checkingOut}
          >
            Cancel sale
          </Button>
          <Link href="/manager/pos/camera">
            <Button size="sm" variant="secondary" disabled={checkingOut}>
              Scan more
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <div className="space-y-3">
          {groups.map((group) => (
            <Card key={group.productId}>
              <CardContent className="p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#4CAF50]/15 font-display text-lg font-bold text-[#7ed784]">
                      {group.quantity}×
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white sm:text-base">
                        {group.productName}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {formatMoney(group.unitPrice)} each
                        {group.quantityMultiplier > 1
                          ? ` · ${group.quantityMultiplier} base units per scan`
                          : ""}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-display text-lg font-bold tabular-nums text-white">
                      {formatMoney(group.total)}
                    </p>
                    <button
                      type="button"
                      onClick={() => removeLastProductScan(group.productId)}
                      disabled={checkingOut}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-muted transition-colors hover:text-danger disabled:opacity-50"
                    >
                      Remove one
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-white/[0.06] pt-3">
                  {group.scans.map((scan) => (
                    <button
                      key={scan.barcode}
                      type="button"
                      onClick={() => removeScan(scan.barcode)}
                      disabled={checkingOut}
                      title="Remove this scanned label"
                      className="group inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#232327] px-2.5 py-1 font-mono text-[10px] text-muted transition-colors hover:border-danger/40 hover:text-danger disabled:opacity-50"
                    >
                      {scan.barcode}
                      <span aria-hidden="true" className="text-xs leading-none">
                        ×
                      </span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}

          <p className="px-1 text-[11px] text-muted">
            Prices are re-checked against PostgreSQL when payment is confirmed.
            Each scanned label is then marked sold.
          </p>
        </div>

        <div className="space-y-4 lg:sticky lg:top-4 lg:h-fit">
          <Card>
            <CardContent className="space-y-4 p-5">
              <div>
                <p className="text-sm font-semibold text-white">Payment method</p>
                <p className="text-[11px] text-muted">
                  Choose how the customer is paying.
                </p>
              </div>

              <MarketPosPaymentMethodPicker
                value={paymentMethod}
                onChange={setPaymentMethod}
                disabled={checkingOut}
              />

              <div className="space-y-1.5 border-t border-dashed border-white/10 pt-3 text-xs">
                <div className="flex justify-between text-muted">
                  <span>Scanned labels</span>
                  <span className="tabular-nums text-foreground">
                    {itemCount}
                  </span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>Subtotal</span>
                  <span className="tabular-nums text-foreground">
                    {formatMoney(subtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>Tax ({taxRatePercent}%)</span>
                  <span className="tabular-nums text-foreground">
                    {formatMoney(taxAmount)}
                  </span>
                </div>
                <div className="mt-2 flex items-end justify-between rounded-2xl bg-[#4CAF50]/10 px-4 py-3">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#7ed784]">
                    Total due
                  </span>
                  <span className="font-display text-2xl font-bold tabular-nums text-white">
                    {formatMoney(grandTotal)}
                  </span>
                </div>
              </div>

              {checkoutError ? (
                <p
                  role="alert"
                  className="rounded-2xl border border-danger/25 bg-danger/10 px-4 py-2.5 text-xs font-medium text-[#ff9a97]"
                >
                  {checkoutError}
                </p>
              ) : null}

              <Button
                className="w-full"
                size="lg"
                isLoading={checkingOut}
                onClick={handleConfirm}
                disabled={itemCount === 0}
              >
                Confirm payment · {formatMoney(grandTotal)}
              </Button>

              <button
                type="button"
                onClick={() => {
                  clearScans();
                  setCheckoutError(null);
                }}
                disabled={checkingOut}
                className="flex w-full items-center justify-center gap-1.5 text-[11px] font-semibold text-muted transition-colors hover:text-danger disabled:opacity-50"
              >
                <TrashIcon />
                Clear scanned cart
              </button>
            </CardContent>
          </Card>

          <div className="rounded-2xl border border-white/[0.06] bg-[#232327] px-4 py-3 text-[11px] text-muted">
            <p className="font-semibold text-foreground">Sold-label protection</p>
            <p className="mt-1">
              The server rejects any label that was already sold, even if two
              terminals scan it at the same time.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

