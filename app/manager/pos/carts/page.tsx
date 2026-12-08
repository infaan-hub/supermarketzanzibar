// Manager POS · InStore cart.
//
// Every scanned unit is already in the barcode-level cart. This page groups
// scans into compact product cards (`× quantity`), lets the cashier remove a
// label, chooses the payment method, and confirms the server-priced checkout.

"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { CloseIcon, TrashIcon } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { MarketPosPaymentMethodPicker } from "@/components/pos/market-pos-payment-methods";
import {
  PosAlert,
  PosHeader,
  PosTotalBar,
} from "@/components/pos/pos-ui";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";
import { useMarketPosCart } from "@/hooks/useMarketPosCart";
import { useToast } from "@/components/ui/toast";
import { formatMoney } from "@/lib/format";

export default function ManagerPosCartPage() {
  const router = useRouter();
  const toast = useToast();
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
    grandTotal,
    discount,
    setDiscount,
    removeScan,
    removeLastProductScan,
    clearScans,
    checkout,
  } = useMarketPosCart();

  const handleConfirm = async () => {
    const receipt = await checkout();
    if (receipt) {
      if (receipt.offline) {
        toast.toast("Saved offline — will sync when back online.", "info");
      } else {
        toast.success("Sale completed — receipt ready.");
      }
      router.push("/manager/pos/receipt");
    }
  };

  if (itemCount === 0) {
    return (
      <div className="mx-auto w-full max-w-[900px] space-y-5">
        <SupermarketBrand />
        <PosHeader eyebrow="Manager POS · InStore" title="Cart & payment" />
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
    <div className="mx-auto w-full max-w-[1220px] space-y-3 sm:space-y-5">
      <PosHeader
        eyebrow="Manager POS · InStore"
        title="Cart & payment"
        description={
          <>
            {itemCount} scanned label{itemCount === 1 ? "" : "s"} ·{" "}
            {baseUnitCount} base unit{baseUnitCount === 1 ? "" : "s"} ·{" "}
            {groups.length} product{groups.length === 1 ? "" : "s"}
          </>
        }
        actions={
          <>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2.5 text-[11px] sm:h-8"
              onClick={() => {
                clearScans();
                router.push("/manager/pos/camera");
              }}
              disabled={checkingOut}
            >
              Cancel sale
            </Button>
            <Link href="/manager/pos/camera">
              <Button size="sm" variant="secondary" className="h-7 px-2.5 text-[11px] sm:h-8" disabled={checkingOut}>
                Scan more
              </Button>
            </Link>
          </>
        }
      />

      <SupermarketBrand />
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <div className="space-y-2 sm:space-y-3">
          {groups.map((group) => (
            <Card key={group.productId}>
              <CardContent className="p-2.5 pt-2.5 sm:p-4 sm:pt-4 lg:p-5">
                <div className="flex items-start justify-between gap-2 sm:gap-3">
                  <div className="flex min-w-0 items-start gap-2 sm:gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#4CAF50]/10 text-xs font-semibold text-[#7ed784] sm:h-11 sm:w-11 sm:text-base">
                      {group.quantity}×
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-white sm:text-sm lg:text-base">
                        {group.productName}
                      </p>
                      <p className="mt-0.5 text-[9px] text-muted sm:text-[11px]">
                        {formatMoney(group.unitPrice)} each
                        {group.quantityMultiplier > 1
                          ? ` · ${group.quantityMultiplier} base units per scan`
                          : ""}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-white sm:text-base">
                      {formatMoney(group.total)}
                    </p>
                    <button
                      type="button"
                      onClick={() => removeLastProductScan(group.productId)}
                      disabled={checkingOut}
                      className="mt-0.5 inline-flex items-center gap-1 text-[9px] font-semibold text-muted transition-colors hover:text-danger disabled:opacity-50 sm:mt-1 sm:text-[11px]"
                    >
                      Remove one
                    </button>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap gap-1 border-t border-white/[0.06] pt-2 sm:mt-3 sm:gap-1.5 sm:pt-3">
                  {group.scans.map((scan) => (
                    <button
                      key={scan.barcode}
                      type="button"
                      onClick={() => removeScan(scan.barcode)}
                      disabled={checkingOut}
                      title="Remove this scanned label"
                      className="group inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#232327] px-2 py-0.5 font-mono text-[9px] text-muted transition-colors hover:border-danger/40 hover:text-danger disabled:opacity-50 sm:px-2.5 sm:py-1 sm:text-[10px]"
                    >
                      {scan.barcode}
                      <CloseIcon className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}

          <p className="px-1 text-[9px] leading-snug text-muted sm:text-[11px]">
            Prices are re-checked on the server when payment is confirmed.
            Each scanned label is then marked sold.
          </p>
        </div>

        <div className="space-y-2.5 sm:space-y-4 lg:sticky lg:top-4 lg:h-fit">
          <Card>
            <CardContent className="space-y-2.5 p-2.5 pt-2.5 sm:space-y-4 sm:p-4 sm:pt-4 lg:p-5">
              <div>
                <p className="text-[13px] font-semibold text-white sm:text-sm">Payment method</p>
                <p className="text-[9px] text-muted sm:text-[11px]">
                  Choose how the customer is paying.
                </p>
              </div>

              <MarketPosPaymentMethodPicker
                value={paymentMethod}
                onChange={setPaymentMethod}
                disabled={checkingOut}
              />

              <div>
                <label
                  htmlFor="pos-discount"
                  className="text-[13px] font-semibold text-white sm:text-sm"
                >
                  Discount{" "}
                  <span className="font-normal text-muted">(optional)</span>
                </label>
                <Input
                  id="pos-discount"
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  placeholder="0"
                  value={discount === 0 ? "" : discount}
                  onChange={(e) =>
                    setDiscount(
                      e.target.value === "" ? 0 : Number(e.target.value),
                    )
                  }
                  disabled={checkingOut}
                  className="mt-1.5 h-9 text-xs sm:h-11 sm:text-sm"
                />
              </div>

              <div className="space-y-1 border-t border-dashed border-white/10 pt-2 text-xs sm:space-y-1.5 sm:pt-3">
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
                {discount > 0 && (
                  <div className="flex justify-between text-muted">
                    <span>Discount</span>
                    <span className="tabular-nums text-foreground">
                      −{formatMoney(discount)}
                    </span>
                  </div>
                )}
                <PosTotalBar
                  label="Total due"
                  value={formatMoney(grandTotal)}
                  className="mt-1.5 p-2.5 sm:mt-2 sm:px-4 sm:py-3"
                />
              </div>

              {checkoutError ? (
                <PosAlert kind="error">{checkoutError}</PosAlert>
              ) : null}

              <Button
                className="h-9 w-full text-xs sm:h-11 sm:text-sm"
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
                className="flex w-full items-center justify-center gap-1.5 text-[10px] font-semibold text-muted transition-colors hover:text-danger disabled:opacity-50 sm:text-[11px]"
              >
                <TrashIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                Clear scanned cart
              </button>
            </CardContent>
          </Card>

          <div className="rounded-xl border border-white/[0.06] bg-[#232327] p-2.5 text-[10px] text-muted sm:px-4 sm:py-3 sm:text-[11px]">
            <p className="font-semibold text-foreground">Already-sold labels</p>
            <p className="mt-0.5 sm:mt-1">
              The server rejects any label that was already sold, even if two
              terminals scan it at the same time.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
