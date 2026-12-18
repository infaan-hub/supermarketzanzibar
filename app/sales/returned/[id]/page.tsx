// Return products to stock (`/sales/returned/:id`).
//
// Every product of the sale is listed. Scan the sold product (its primary
// code or a unit label sold on this sale) to pull that product's data in;
// then its "Return to stock" button puts the quantity back and sends you to
// the products page.

"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  const router = useRouter();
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

  useEffect(() => {
    void load();
  }, [load]);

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

      const match = sale.items.find(
        (item) =>
          !item.returned &&
          (item.barcode === code || item.soldBarcodes.includes(code)),
      );

      if (!match) {
        setScanError(
          `Barcode ${code} was not sold in this sale. Scan the sold product label.`,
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
      // Back to the products list, as before the sale.
      router.push(portalHref(user?.role, "/products"));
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
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
      <div>
        <Link
          href={salesReturnHref}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground hover:underline"
        >
          <ArrowLeftIcon className="h-3 w-3" />
          Sale returns / refunds
        </Link>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Return products · Sale #{sale.id}
          </h1>
          {sale.controlNumber ? (
            <Badge variant="secondary">Control #{sale.controlNumber}</Badge>
          ) : null}
          <Badge variant="warning">
            {scannedCount}/{pendingItems.length} scanned
          </Badge>
        </div>
        <p className="mt-1 text-sm text-muted">
          Scan each sold product to pull its data in, then press Return to
          stock. Each product goes back one by one.
        </p>
      </div>

      {sale.isCancelled ? (
        <p className="rounded-md border border-danger/20 bg-danger/10 p-3 text-sm text-danger">
          This sale was already cancelled and its items restocked.
        </p>
      ) : sale.allReturned ? (
        <EmptyState
          title="Every product is back in stock"
          description="Nothing left to return on this sale."
          action={
            <Link href={portalHref(user?.role, "/products")}>
              <Button>Go to products</Button>
            </Link>
          }
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Scan a sold product</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={submitManualScan} className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={scanValue}
                onChange={(event) => setScanValue(event.target.value)}
                placeholder="Scan or type the sold product barcode"
                aria-label="Sold product barcode"
                autoComplete="off"
                spellCheck={false}
                className="sm:max-w-sm"
              />
              <Button type="submit" disabled={!scanValue.trim()}>
                Scan
              </Button>
            </form>
            <BarcodeCameraScanner
              continuous
              beepOnScan
              rejectBeepOnScan
              onScan={handleScan}
              startLabel="Scan with camera"
              activeHint="Point the camera at the sold product label."
            />
            {scanError ? (
              <p
                role="alert"
                className="rounded-md border border-danger/20 bg-danger/10 p-3 text-sm text-danger"
              >
                {scanError}
              </p>
            ) : null}
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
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
              <CardContent className="space-y-3 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">
                      {item.productName}
                    </p>
                    <p className="font-mono text-[11px] text-muted">
                      {item.barcode ?? "no primary barcode"}
                      {item.soldBarcodes.length > 0
                        ? ` · ${item.soldBarcodes.length} sold label(s)`
                        : ""}
                    </p>
                  </div>
                  {item.returned ? (
                    <Badge variant="success">Returned to stock</Badge>
                  ) : ready ? (
                    <Badge variant="warning">Scanned · ready to return</Badge>
                  ) : (
                    <Badge variant="secondary">Waiting for scan</Badge>
                  )}
                </div>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-xs text-muted">Unit price</dt>
                    <dd className="tabular-nums">{formatMoney(item.price)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Quantity</dt>
                    <dd className="tabular-nums">{item.quantity}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Line total</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatMoney(item.lineTotal)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Scanned code</dt>
                    <dd className="truncate font-mono text-xs">
                      {scannedBarcode ?? "—"}
                    </dd>
                  </div>
                </dl>

                {ready ? (
                  <Button
                    variant="success"
                    isLoading={returningItemId === item.id}
                    disabled={Boolean(returningItemId)}
                    onClick={() => void handleReturnToStock(item.id)}
                  >
                    Return to stock
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {pendingItems.length > 0 ? (
        <p className="text-xs text-muted">
          Tip: you can scan either the product&apos;s main barcode or any unit
          label that was sold on this sale.
        </p>
      ) : null}
    </div>
  );
}
