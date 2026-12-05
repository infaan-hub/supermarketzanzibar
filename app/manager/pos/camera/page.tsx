// Market POS · InStore camera scanner.
//
// The camera stays open and every accepted stock-unit label is added once.
// A new label chirps high; a duplicate, sold, or unknown label buzzes low.
// Keyboard-wedge scanners can use the manual field at any time.

"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { BarcodeCameraScanner } from "@/components/barcode-camera-scanner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useMarketPosCart } from "@/hooks/useMarketPosCart";
import { lookupBarcode } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { playAcceptBeep, playRejectBeep } from "@/lib/pos-beeps";

type ScanFeedback =
  | { kind: "success"; message: string }
  | { kind: "error"; message: string }
  | null;

function CameraBadgeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-5 w-5"
    >
      <path d="M4 7h2.5l1.4-2h8.2l1.4 2H20a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13" r="3.4" />
    </svg>
  );
}

function BarcodeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-5 w-5"
    >
      <path d="M4 6v12M8 6v12M12 6v12M16 6v12M20 6v12" />
    </svg>
  );
}

export default function MarketPosCameraPage() {
  const {
    groups,
    scans,
    itemCount,
    baseUnitCount,
    subtotal,
    taxRatePercent,
    taxAmount,
    grandTotal,
    hasBarcode,
    addScan,
    removeScan,
    removeLastProductScan,
    clearScans,
  } = useMarketPosCart();

  const [manualValue, setManualValue] = useState("");
  const [manualBusy, setManualBusy] = useState(false);
  const [feedback, setFeedback] = useState<ScanFeedback>(null);
  const manualInputRef = useRef<HTMLInputElement>(null);

  const handleBarcode = useCallback(
    async (raw: string): Promise<boolean> => {
      const barcode = raw.trim();
      if (!barcode) return false;

      if (hasBarcode(barcode)) {
        setFeedback({
          kind: "error",
          message: `Already scanned: ${barcode}`,
        });
        return false;
      }

      try {
        const result = await lookupBarcode(barcode);

        if (result.isSold) {
          setFeedback({
            kind: "error",
            message: `Barcode ${barcode} has already been sold.`,
          });
          return false;
        }

        if (!result.inStock || result.availableUnits <= 0) {
          setFeedback({
            kind: "error",
            message: `${result.product.name} is out of stock.`,
          });
          return false;
        }

        const added = addScan({
          barcode: result.barcode,
          productId: result.product.id,
          productName: result.product.name,
          price: Number(result.price),
          unitPrice: Number(result.product.unitPrice),
          quantityMultiplier: result.packaging.quantityMultiplier,
          unitId: result.packaging.unitId,
        });

        if (!added) {
          setFeedback({
            kind: "error",
            message: `Already scanned: ${barcode}`,
          });
          return false;
        }

        setFeedback({
          kind: "success",
          message: `${result.product.name} · ${formatMoney(result.price)}`,
        });
        return true;
      } catch (error) {
        setFeedback({
          kind: "error",
          message:
            error instanceof Error
              ? error.message
              : "Unable to resolve this barcode.",
        });
        return false;
      }
    },
    [addScan, hasBarcode],
  );

  const handleCameraScan = useCallback(
    (barcode: string) => handleBarcode(barcode),
    [handleBarcode],
  );

  const submitManualScan = async (event: React.FormEvent) => {
    event.preventDefault();
    const code = manualValue.trim();
    if (!code || manualBusy) return;

    setManualBusy(true);
    const accepted = await handleBarcode(code);
    if (accepted) playAcceptBeep();
    else playRejectBeep();

    setManualValue("");
    setManualBusy(false);
    manualInputRef.current?.focus();
  };

  return (
    <div className="mx-auto w-full max-w-[1220px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-primary">
            Market POS · InStore
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Scan stock barcodes
          </h1>
          <p className="max-w-2xl text-xs text-muted sm:text-sm">
            Point the camera at each unit label. Accepted labels beep once;
            duplicates and sold labels buzz and are not added.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/manager/pos">
            <Button size="sm" variant="ghost">
              POS home
            </Button>
          </Link>
          <Link href="/manager/pos/carts">
            <Button size="sm" variant="secondary">
              Cart ({itemCount})
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="space-y-4">
          <Card>
            <CardContent className="space-y-4 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#4CAF50]/15 text-[#7ed784]">
                    <CameraBadgeIcon />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Camera scanner
                    </p>
                    <p className="text-[11px] text-muted">
                      Continuous mode · beep on accept / reject
                    </p>
                  </div>
                </div>
                <span className="rounded-full border border-[#4CAF50]/30 bg-[#4CAF50]/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#7ed784]">
                  Live
                </span>
              </div>

              <BarcodeCameraScanner
                continuous
                beepOnScan
                rejectBeepOnScan
                onScan={handleCameraScan}
                startLabel="Start camera"
                activeHint="Hold each label steady inside the frame."
              />

              <div className="border-t border-white/[0.07] pt-4">
                <form onSubmit={submitManualScan} className="space-y-2">
                  <label
                    htmlFor="manual-barcode"
                    className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted"
                  >
                    <BarcodeIcon />
                    Manual / keyboard scanner
                  </label>
                  <div className="flex gap-2">
                    <Input
                      id="manual-barcode"
                      ref={manualInputRef}
                      value={manualValue}
                      onChange={(event) => setManualValue(event.target.value)}
                      placeholder="Scan or type a barcode, then press Enter"
                      autoComplete="off"
                      spellCheck={false}
                      inputMode="text"
                      disabled={manualBusy}
                    />
                    <Button type="submit" isLoading={manualBusy} disabled={!manualValue.trim()}>
                      Add
                    </Button>
                  </div>
                </form>
              </div>

              {feedback ? (
                <p
                  role="status"
                  aria-live="polite"
                  className={
                    feedback.kind === "success"
                      ? "rounded-2xl border border-[#4CAF50]/25 bg-[#4CAF50]/10 px-4 py-2.5 text-xs font-medium text-[#9ae6a1]"
                      : "rounded-2xl border border-danger/25 bg-danger/10 px-4 py-2.5 text-xs font-medium text-[#ff9a97]"
                  }
                >
                  {feedback.message}
                </p>
              ) : null}
            </CardContent>
          </Card>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-2xl border border-white/[0.07] bg-[#232327] px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
                Scans
              </p>
              <p className="mt-1 font-display text-xl font-bold text-white">
                {itemCount}
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.07] bg-[#232327] px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
                Base units
              </p>
              <p className="mt-1 font-display text-xl font-bold text-white">
                {baseUnitCount}
              </p>
            </div>
            <div className="rounded-2xl border border-white/[0.07] bg-[#232327] px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
                Subtotal
              </p>
              <p className="mt-1 truncate font-display text-xl font-bold text-white">
                {formatMoney(subtotal)}
              </p>
            </div>
          </div>
        </div>

        <Card className="h-fit lg:sticky lg:top-4">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">Current cart</p>
                <p className="text-[11px] text-muted">
                  {itemCount === 0
                    ? "No labels scanned yet"
                    : `${itemCount} scan${itemCount === 1 ? "" : "s"} · ${baseUnitCount} base unit${baseUnitCount === 1 ? "" : "s"}`}
                </p>
              </div>
              {scans.length > 0 ? (
                <button
                  type="button"
                  onClick={clearScans}
                  className="text-[11px] font-semibold text-muted transition-colors hover:text-danger"
                >
                  Clear
                </button>
              ) : null}
            </div>

            {groups.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 px-4 py-10 text-center">
                <p className="text-sm font-medium text-foreground">
                  Ready for the first scan
                </p>
                <p className="mt-1 text-xs text-muted">
                  Scanned products appear here with their quantity.
                </p>
              </div>
            ) : (
              <div className="max-h-[46vh] space-y-2 overflow-y-auto pr-1">
                {groups.map((group) => (
                  <div
                    key={group.productId}
                    className="rounded-2xl border border-white/[0.06] bg-[#232327] p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {group.productName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted">
                          ×{group.quantity} · {formatMoney(group.unitPrice)} each
                          {group.quantityMultiplier > 1
                            ? ` · ${group.quantityMultiplier} units/scan`
                            : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <p className="text-sm font-bold tabular-nums text-foreground">
                          {formatMoney(group.total)}
                        </p>
                        <button
                          type="button"
                          onClick={() => removeLastProductScan(group.productId)}
                          aria-label={`Remove one ${group.productName}`}
                          className="flex h-6 w-6 items-center justify-center rounded-full border border-white/10 text-xs text-muted transition-colors hover:border-danger/40 hover:text-danger"
                        >
                          −
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1">
                      {group.scans.map((scan) => (
                        <button
                          key={scan.barcode}
                          type="button"
                          onClick={() => removeScan(scan.barcode)}
                          title="Remove this scan"
                          className="rounded-full border border-white/10 bg-[#2a2a2e] px-2 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-danger/40 hover:text-danger"
                        >
                          {scan.barcode}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5 border-t border-dashed border-white/10 pt-3 text-xs">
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
              <div className="flex items-end justify-between pt-1">
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
                  Total
                </span>
                <span className="font-display text-xl font-bold tabular-nums text-white">
                  {formatMoney(grandTotal)}
                </span>
              </div>
            </div>

            <Link href="/manager/pos/carts" className="block">
              <Button className="w-full" disabled={itemCount === 0}>
                Review cart & pay
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

