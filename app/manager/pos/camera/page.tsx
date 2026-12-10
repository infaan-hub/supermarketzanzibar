// Manager POS · InStore camera scanner.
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
import {
  BarcodeIcon,
  CameraIcon,
  MinusIcon,
} from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import {
  PosAlert,
  PosHeader,
  PosIconChip,
  PosTile,
} from "@/components/pos/pos-ui";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";
import { useMarketPosCart } from "@/hooks/useMarketPosCart";
import { lookupBarcode } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { playAcceptBeep, playRejectBeep } from "@/lib/pos-beeps";

type ScanFeedback =
  | { kind: "success"; message: string }
  | { kind: "error"; message: string }
  | null;

export default function ManagerPosCameraPage() {
  const {
    groups,
    scans,
    itemCount,
    baseUnitCount,
    subtotal,
    grandTotal,
    hasBarcode,
    pendingCount,
    isPendingScan,
    addProvisionalScan,
    settleScan,
    addScan,
    removeScan,
    removeLastProductScan,
    clearScans,
  } = useMarketPosCart();

  const [manualValue, setManualValue] = useState("");
  const [manualBusy, setManualBusy] = useState(false);
  const [feedback, setFeedback] = useState<ScanFeedback>(null);
  const manualInputRef = useRef<HTMLInputElement>(null);

  /**
   * Background verification for a decoded barcode. Settles the provisional
   * (optimistic) scan on success; rolls it back on failure so the scanner
   * plays the decline buzz. Manual entry uses the same path without a
   * provisional scan.
   */
  const verifyBarcode = useCallback(
    async (raw: string): Promise<boolean> => {
      const barcode = raw.trim();
      if (!barcode) return false;

      const pending = isPendingScan(barcode);
      if (!pending && hasBarcode(barcode)) {
        setFeedback({
          kind: "error",
          message: `Already scanned: ${barcode}`,
        });
        return false;
      }

      try {
        const result = await lookupBarcode(barcode);

        if (result.isSold) {
          removeScan(barcode);
          setFeedback({
            kind: "error",
            message: `Barcode ${barcode} has already been sold.`,
          });
          return false;
        }

        if (!result.inStock || result.availableUnits <= 0) {
          removeScan(barcode);
          setFeedback({
            kind: "error",
            message: `${result.product.name} is out of stock.`,
          });
          return false;
        }

        const data = {
          productId: result.product.id,
          productName: result.product.name,
          price: Number(result.price),
          unitPrice: Number(result.product.unitPrice),
          quantityMultiplier: result.packaging.quantityMultiplier,
          unitId: result.packaging.unitId,
        };

        if (pending) {
          // The cashier may have removed the chip while it was verifying;
          // settleScan then reports false and the scan counts as declined.
          if (!settleScan(barcode, data)) return false;
        } else {
          const added = addScan({ barcode: result.barcode, ...data });
          if (!added) {
            setFeedback({
              kind: "error",
              message: `Already scanned: ${barcode}`,
            });
            return false;
          }
        }

        setFeedback({
          kind: "success",
          message: `${result.product.name} · ${formatMoney(result.price)}`,
        });
        return true;
      } catch (error) {
        removeScan(barcode);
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
    [addScan, hasBarcode, isPendingScan, removeScan, settleScan],
  );

  /** Instant optimistic handling on decode: show the chip now, verify later. */
  const handleOptimisticScan = useCallback(
    (raw: string): boolean => {
      const barcode = raw.trim();
      if (!barcode) return false;
      if (hasBarcode(barcode) || !addProvisionalScan(barcode)) {
        setFeedback({
          kind: "error",
          message: `Already scanned: ${barcode}`,
        });
        return false;
      }
      setFeedback({
        kind: "success",
        message: `Verifying ${barcode}…`,
      });
      return true;
    },
    [addProvisionalScan, hasBarcode],
  );

  const handleCameraScan = useCallback(
    (barcode: string) => verifyBarcode(barcode),
    [verifyBarcode],
  );

  const submitManualScan = async (event: React.FormEvent) => {
    event.preventDefault();
    const code = manualValue.trim();
    if (!code || manualBusy) return;

    setManualBusy(true);
    const accepted = await verifyBarcode(code);
    if (accepted) playAcceptBeep();
    else playRejectBeep();

    setManualValue("");
    setManualBusy(false);
    manualInputRef.current?.focus();
  };

  return (
    <div className="mx-auto w-full max-w-[1220px] space-y-3 sm:space-y-5">
      <PosHeader
        eyebrow="Manager POS · InStore"
        title="Scan stock barcodes"
        description="Point the camera at each unit label. Accepted labels beep once; duplicates and sold labels buzz and are not added."
        actions={
          <>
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
          </>
        }
      />

      <SupermarketBrand />
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="space-y-2.5 sm:space-y-4">
          <Card>
            <CardContent className="space-y-2.5 p-3 pt-3 sm:space-y-4 sm:p-5 sm:pt-5">
              <div className="flex items-start justify-between gap-2 sm:gap-3">
                <div className="flex items-center gap-2 sm:gap-3">
                  <PosIconChip className="h-8 w-8 sm:h-11 sm:w-11">
                    <CameraIcon className="h-4 w-4 sm:h-5 sm:w-5" />
                  </PosIconChip>
                  <div>
                    <p className="text-[13px] font-semibold text-white sm:text-sm">
                      Camera scanner
                    </p>
                    <p className="text-[9px] text-muted sm:text-[11px]">
                      Continuous mode · beep on accept / reject
                    </p>
                  </div>
                </div>
                <span className="rounded-md bg-[#4CAF50]/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-[#7ed784] sm:px-2.5 sm:py-1 sm:text-[10px]">
                  Live
                </span>
              </div>

              <BarcodeCameraScanner
                continuous
                optimistic
                beepOnScan
                rejectBeepOnScan
                onOptimisticScan={handleOptimisticScan}
                onScan={handleCameraScan}
                startLabel="Start camera"
                activeHint="Hold each label steady, 15–20 cm from the camera."
              />

              <div className="border-t border-white/[0.07] pt-2.5 sm:pt-4">
                <form onSubmit={submitManualScan} className="space-y-1.5 sm:space-y-2">
                  <label
                    htmlFor="manual-barcode"
                    className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-muted sm:text-[11px]"
                  >
                    <BarcodeIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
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
                      className="h-9 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm lg:h-9"
                    />
                    <Button type="submit" className="h-9 px-3 text-xs sm:px-4 sm:text-sm" isLoading={manualBusy} disabled={!manualValue.trim()}>
                      Add
                    </Button>
                  </div>
                </form>
              </div>

              {feedback ? (
                <PosAlert kind={feedback.kind}>{feedback.message}</PosAlert>
              ) : null}
            </CardContent>
          </Card>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <PosTile
              label="Scans"
              value={itemCount}
              className="p-2 sm:p-3"
              valueClassName="font-display text-base font-semibold tabular-nums text-white sm:text-xl"
            />
            <PosTile
              label="Base units"
              value={baseUnitCount}
              className="p-2 sm:p-3"
              valueClassName="font-display text-base font-semibold tabular-nums text-white sm:text-xl"
            />
            <PosTile
              label="Subtotal"
              value={formatMoney(subtotal)}
              className="p-2 sm:p-3"
              valueClassName="truncate font-display text-base font-semibold tabular-nums text-white sm:text-xl"
            />
          </div>
        </div>

        <Card className="h-fit lg:sticky lg:top-4">
          <CardContent className="space-y-2.5 p-3 pt-3 sm:space-y-4 sm:p-5 sm:pt-5">
            <div className="flex items-start justify-between gap-2 sm:gap-3">
              <div>
                <p className="text-[13px] font-semibold text-white sm:text-sm">Current cart</p>
                <p className="text-[9px] text-muted sm:text-[11px]">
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
              <div className="rounded-xl border border-dashed border-white/10 p-3 text-center sm:px-4 sm:py-10">
                <p className="text-[13px] font-medium text-foreground sm:text-sm">
                  Ready for the first scan
                </p>
                <p className="mt-0.5 text-[10px] text-muted sm:mt-1 sm:text-xs">
                  Scanned products appear here with their quantity.
                </p>
              </div>
            ) : (
              <div className="max-h-[46vh] space-y-2 overflow-y-auto pr-1">
                {groups.map((group) => (
                  <div
                    key={group.productId}
                    className="rounded-xl border border-white/[0.06] bg-[#232327] p-2.5 sm:p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-foreground sm:text-sm">
                          {group.productName}
                        </p>
                        {group.scans.some((scan) => scan.pending) && (
                          <span className="mt-1 inline-block rounded bg-[#4CAF50]/15 px-1.5 py-0.5 text-[9px] font-semibold text-[#7ed784]">
                            Verifying…
                          </span>
                        )}
                        <p className="mt-0.5 text-[9px] text-muted sm:text-[11px]">
                          ×{group.quantity} · {formatMoney(group.unitPrice)} each
                          {group.quantityMultiplier > 1
                            ? ` · ${group.quantityMultiplier} units/scan`
                            : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <p className="text-[13px] font-bold tabular-nums text-foreground sm:text-sm">
                          {formatMoney(group.total)}
                        </p>
                        <button
                          type="button"
                          onClick={() => removeLastProductScan(group.productId)}
                          aria-label={`Remove one ${group.productName}`}
                          className="flex h-5 w-5 items-center justify-center rounded-full border border-white/10 text-xs text-muted transition-colors hover:border-danger/40 hover:text-danger sm:h-6 sm:w-6"
                        >
                          <MinusIcon className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-1.5 flex flex-wrap gap-1 sm:mt-2">
                      {group.scans.map((scan) => (
                        <button
                          key={scan.barcode}
                          type="button"
                          onClick={() => removeScan(scan.barcode)}
                          title="Remove this scan"
                          className="rounded-md border border-white/10 bg-[#2a2a2e] px-1.5 py-0.5 font-mono text-[9px] text-muted transition-colors hover:border-danger/40 hover:text-danger sm:px-2 sm:text-[10px]"
                        >
                          {scan.barcode}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1 border-t border-dashed border-white/10 pt-2 text-xs sm:space-y-1.5 sm:pt-3">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span className="tabular-nums text-foreground">
                  {formatMoney(subtotal)}
                </span>
              </div>
              <div className="flex items-end justify-between pt-0.5 sm:pt-1">
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
                  Total
                </span>
                <span className="font-display text-base font-semibold tabular-nums text-white sm:text-xl">
                  {formatMoney(grandTotal)}
                </span>
              </div>
            </div>

            {pendingCount > 0 ? (
              <Button className="h-9 w-full text-xs sm:h-10 sm:text-sm" disabled>
                Verifying scans…
              </Button>
            ) : (
              <Link href="/manager/pos/carts" className="block">
                <Button className="h-9 w-full text-xs sm:h-10 sm:text-sm" disabled={itemCount === 0}>
                  Review cart & pay
                </Button>
              </Link>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
