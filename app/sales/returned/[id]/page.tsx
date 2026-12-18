// Return products to stock (`/sales/returned/:id`).
//
// Every product of the sale is listed. Scan the sold product (its primary
// code or a unit label sold on this sale) to pull that product's data in;
// then its "Return to stock" button puts the quantity back and sends you to
// the products page.

"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { SkeletonText } from "@/components/ui/skeleton";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { BarcodeCameraScanner } from "@/components/barcode-camera-scanner";
import { useAuth } from "@/components/auth/auth-provider";
import { useToast } from "@/components/ui/toast";
import { portalHref } from "@/lib/auth/roles";
import { fetchSaleReturnDetail, returnSaleItem } from "@/lib/api";
import { playAcceptBeep, playRejectBeep } from "@/lib/pos-beeps";
import { formatMoney } from "@/lib/format";
import type { SaleReturnDetail } from "@/types/api";

export default function ReturnedSalePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { user } = useAuth();
  const toast = useToast();

  const [sale, setSale] = useState<SaleReturnDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [scanValue, setScanValue] = useState("");
  const [scanError, setScanError] = useState<string | null>(null);
  // saleItemId -> the barcode that unlocked it.
  const [scannedByItem, setScannedByItem] = useState<Record<string, string>>(
    {},
  );
  const [returningItemId, setReturningItemId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const detail = await fetchSaleReturnDetail(id);
      setSale(detail);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Unable to load sale.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  /** Quiet refresh after a return: updates the lines without the page
   *  flashing back to its skeleton. */
  const refreshSale = useCallback(async () => {
    try {
      const detail = await fetchSaleReturnDetail(id);
      setSale(detail);
    } catch {
      // Keep the data already on screen.
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // A barcode handed over from the sales list (`?barcode=...`) unlocks that
  // product as if it had just been scanned.
  const preScannedRef = useRef(false);
  useEffect(() => {
    if (!sale || preScannedRef.current) return;
    preScannedRef.current = true;
    const code = new URLSearchParams(window.location.search).get("barcode");
    if (!code) return;
    const match = sale.items.find(
      (item) =>
        !item.returned &&
        (item.barcode === code || item.soldBarcodes.includes(code)),
    );
    if (match) {
      setScannedByItem((prev) => ({ ...prev, [match.id]: code }));
    }
  }, [sale]);

  const scannedCount = useMemo(
    () =>
      sale
        ? sale.items.filter(
            (item) => !item.returned && scannedByItem[item.id],
          ).length
        : 0,
    [sale, scannedByItem],
  );

  /** Match a scanned barcode to a pending line of this sale. */
  const handleScan = useCallback(
    (raw: string): boolean => {
      const code = raw.trim();
      if (!sale || !code) return false;

      // Strictly one by one: a label already used on another line cannot
      // unlock a second product.
      if (Object.values(scannedByItem).includes(code)) {
        setScanError(
          `Barcode ${code} was already scanned. Return that product before scanning it again.`,
        );
        return false;
      }

      const match = sale.items.find(
        (item) =>
          !item.returned &&
          (item.barcode === code || item.soldBarcodes.includes(code)),
      );

      if (!match) {
        setScanError(
          `Barcode ${code} is not a pending label of this sale. It may have been returned already, or it belongs to another sale.`,
        );
        return false;
      }
      if (scannedByItem[match.id]) {
        setScanError(`${match.productName} is already scanned.`);
        return false;
      }

      setScannedByItem((prev) => ({ ...prev, [match.id]: code }));
      setScanError(null);
      return true;
    },
    [sale, scannedByItem],
  );

  /**
   * Background verification for the optimistic camera scan: reload the sale
   * and roll the scan back when the product was returned meanwhile.
   */
  const verifyScan = useCallback(
    async (raw: string): Promise<boolean> => {
      const code = raw.trim();
      if (!code) return false;
      try {
        const fresh = await fetchSaleReturnDetail(id);
        setSale(fresh);
        const stillPending = fresh.items.some(
          (item) =>
            !item.returned &&
            (item.barcode === code || item.soldBarcodes.includes(code)),
        );
        if (!stillPending) {
          setScannedByItem((prev) => {
            const next = { ...prev };
            for (const [itemId, barcode] of Object.entries(next)) {
              if (barcode === code) delete next[itemId];
            }
            return next;
          });
          setScanError(
            "This product was already returned or is not part of this sale.",
          );
          return false;
        }
        return true;
      } catch {
        // A network hiccup must not undo a scan that matched locally.
        return true;
      }
    },
    [id],
  );

  const submitManualScan = (event: React.FormEvent) => {
    event.preventDefault();
    const code = scanValue.trim();
    if (!code) return;
    const accepted = handleScan(code);
    if (accepted) playAcceptBeep();
    else playRejectBeep();
    if (accepted) setScanValue("");
  };

  const handleReturnToStock = async (itemId: string) => {
    if (returningItemId) return;
    const barcode = scannedByItem[itemId];
    if (!barcode) {
      setScanError("Scan the sold product barcode first.");
      return;
    }

    setReturningItemId(itemId);
    setScanError(null);
    try {
      const result = await returnSaleItem(id, itemId, barcode);
      toast.success(
        `${result.quantity} unit(s) of ${result.productName} returned to stock.`,
      );
      // Stay on this screen: drop the consumed scan and refresh the lines so
      // the returned product shows its new state.
      setScannedByItem((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
      setReturningItemId(null);
      await refreshSale();
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : "Unable to return this product to stock.",
      );
      setReturningItemId(null);
    }
  };

  const salesReturnHref = portalHref(user?.role, "/sales/return");

  if (loading) {
    return (
      <div className="mx-auto max-w-[1200px] space-y-6">
        <SkeletonText lines={2} className="w-1/3" />
        <div className="h-72 rounded-lg border border-border p-6">
          <SkeletonText lines={6} />
        </div>
      </div>
    );
  }

  if (loadError || !sale) {
    return (
      <div className="mx-auto max-w-[1200px] space-y-6">
        <h1 className="font-display text-2xl font-bold">Sale #{id}</h1>
        <EmptyState
          title="Unable to load sale"
          description={loadError ?? "Sale not found."}
          action={
            <Link href={salesReturnHref}>
              <Button variant="secondary">Back to returns</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const pendingItems = sale.items.filter((item) => !item.returned);

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-3">
      <div>
        <Link
          href={salesReturnHref}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground hover:underline"
        >
          <ArrowLeftIcon className="h-3 w-3" />
          Sale returns / refunds
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <h1 className="text-base font-semibold tracking-tight text-foreground sm:text-xl">
            Return products · Sale #{sale.id}
          </h1>
          {sale.controlNumber ? (
            <Badge
              variant="secondary"
              className="px-2 py-0 text-[9px] leading-4"
            >
              Control #{sale.controlNumber}
            </Badge>
          ) : null}
          <Badge variant="warning" className="px-2 py-0 text-[9px] leading-4">
            {scannedCount}/{pendingItems.length} scanned
          </Badge>
        </div>
        <p className="mt-1 hidden text-sm text-muted sm:block">
          Scan each sold product to pull its data in, then press Return to
          stock. Each product goes back one by one.
        </p>
      </div>

      {sale.allReturned ? (
        <EmptyState
          title="Every product is back in stock"
          description="Nothing left to return on this sale."
          action={
            <Link href={portalHref(user?.role, "/products")}>
              <Button>Go to products</Button>
            </Link>
          }
        />
      ) : sale.isCancelled ? (
        <p className="rounded-md border border-danger/20 bg-danger/10 p-3 text-sm text-danger">
          This sale was already cancelled and its items restocked.
        </p>
      ) : (
        <Card>
          <CardHeader className="p-2.5 sm:p-3">
            <CardTitle className="text-xs sm:text-sm">
              Scan a sold product
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 p-2.5 pt-0 sm:p-3 sm:pt-0">
            <form onSubmit={submitManualScan} className="flex flex-col gap-1.5 sm:flex-row">
              <Input
                value={scanValue}
                onChange={(event) => setScanValue(event.target.value)}
                placeholder="Scan or type the sold product barcode"
                aria-label="Sold product barcode"
                autoComplete="off"
                spellCheck={false}
                className="h-8 text-xs sm:max-w-xs"
                disabled={Boolean(returningItemId)}
              />
              <Button
                type="submit"
                size="sm"
                disabled={!scanValue.trim() || Boolean(returningItemId)}
              >
                Scan
              </Button>
            </form>
            <BarcodeCameraScanner
              variant="card"
              title="Camera scanner"
              continuous
              optimistic
              beepOnScan
              rejectBeepOnScan
              disabled={Boolean(returningItemId)}
              onOptimisticScan={handleScan}
              onScan={verifyScan}
              startLabel="Scan with camera"
              activeHint="Point the camera at the sold product label."
              helperText="Beep = scanned · buzz = not on this sale or already returned."
            />
            {scanError ? (
              <p
                role="alert"
                className="rounded-md border border-danger/20 bg-danger/10 p-1.5 text-[11px] text-danger"
              >
                {scanError}
              </p>
            ) : null}
          </CardContent>
        </Card>
      )}

      <div className="space-y-1.5">
        {sale.items.map((item) => {
          const scannedBarcode = scannedByItem[item.id];
          const ready = Boolean(scannedBarcode) && !item.returned;
          return (
            <Card
              key={item.id}
              className={
                item.returned
                  ? "border-success/30"
                  : ready
                    ? "border-warning/40"
                    : undefined
              }
            >
              {/* Plain div, not CardContent: CardContent's base pt-0 would
                  leave the top edge thinner than the other three sides. */}
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1.5 p-2.5 sm:p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                    {item.productName}
                  </p>
                  {/* Stock labels actually sold on this sale, not the
                      product's primary catalogue code. */}
                  {item.soldBarcodes.length > 0 ? (
                    <div className="space-y-0.5">
                      {item.soldBarcodes.slice(0, 5).map((barcode) => (
                        <p
                          key={barcode}
                          className="truncate font-mono text-[9px] text-muted"
                        >
                          {barcode}
                        </p>
                      ))}
                      {item.soldBarcodes.length > 5 ? (
                        <p className="text-[9px] text-muted">
                          +{item.soldBarcodes.length - 5} more
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="font-mono text-[9px] text-muted">
                      no sold stock label
                    </p>
                  )}
                </div>
                <div className="justify-self-end">
                  {item.returned ? (
                    <Badge
                      variant="success"
                      className="px-2 py-0 text-[9px] leading-4"
                    >
                      Returned to stock
                    </Badge>
                  ) : ready ? (
                    <Badge
                      variant="warning"
                      className="px-2 py-0 text-[9px] leading-4"
                    >
                      Scanned · ready to return
                    </Badge>
                  ) : (
                    <Badge
                      variant="secondary"
                      className="px-2 py-0 text-[9px] leading-4"
                    >
                      Waiting for scan
                    </Badge>
                  )}
                </div>

                <dl className="col-span-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] sm:grid-cols-4 sm:text-xs">
                  <div className="min-w-0">
                    <dt className="text-[9px] text-muted">Unit price</dt>
                    <dd className="truncate tabular-nums">
                      {formatMoney(item.price)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[9px] text-muted">Quantity</dt>
                    <dd className="truncate tabular-nums">{item.quantity}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[9px] text-muted">Line total</dt>
                    <dd className="truncate font-semibold tabular-nums">
                      {formatMoney(item.lineTotal)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[9px] text-muted">Scanned code</dt>
                    <dd className="truncate font-mono text-[9px]">
                      {scannedBarcode ?? "—"}
                    </dd>
                  </div>
                </dl>

                {/* Fixed-height action row: the card never changes size when
                    a scan unlocks (or finishes) its return button. */}
                <div className="col-span-2 flex h-8 items-center">
                  {ready ? (
                    <Button
                      size="sm"
                      variant="success"
                      isLoading={returningItemId === item.id}
                      disabled={Boolean(returningItemId)}
                      onClick={() => void handleReturnToStock(item.id)}
                    >
                      Return to stock
                    </Button>
                  ) : (
                    <p className="text-[10px] text-muted">
                      {item.returned
                        ? "Already returned to stock."
                        : "Scan this product to unlock Return to stock."}
                    </p>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {pendingItems.length > 0 ? (
        <p className="text-[10px] text-muted sm:text-xs">
          Tip: you can scan either the product&apos;s main barcode or any unit
          label that was sold on this sale.
        </p>
      ) : null}
    </div>
  );
}
