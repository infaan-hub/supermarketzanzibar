// Sale returns / refunds (`/sales/return`).
//
// Enter the receipt control number. The sale is looked up in the database:
// no match cancels the return. A match shows everything about the sale, and
// confirming the refund continues to `/sales/returned/:id` where each product
// is scanned and returned to stock one by one.

"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { BarcodeCameraScanner } from "@/components/barcode-camera-scanner";
import { useAuth } from "@/components/auth/auth-provider";
import { portalHref } from "@/lib/auth/roles";
import { fetchSaleReturnDetail, lookupSaleForReturn } from "@/lib/api";
import { playAcceptBeep, playRejectBeep } from "@/lib/pos-beeps";
import {
  formatBusinessDateTime,
  formatMoney,
  paymentMethodLabel,
  paymentStatusLabel,
  paymentStatusTone,
  saleStatusTone,
  statusLabel,
} from "@/lib/format";
import type { SaleReturnDetail } from "@/types/api";

export default function SaleReturnPage() {
  const router = useRouter();
  const { user } = useAuth();
  const salesHref = portalHref(user?.role, "/sales");

  const [controlNumber, setControlNumber] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [sale, setSale] = useState<SaleReturnDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The lookup form collapses once a sale is found so the summary starts
  // right at the top of a phone screen.
  const [showLookup, setShowLookup] = useState(true);
  // Barcode scan panel: a scanned sold label opens the return screen with
  // that product's data already pulled in.
  const [scanOpen, setScanOpen] = useState(false);
  const [scanValue, setScanValue] = useState("");
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const handleLookup = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = controlNumber.trim();
    if (!value || lookupBusy) return;

    setLookupBusy(true);
    setError(null);
    setSale(null);
    setScanOpen(false);
    setScanValue("");
    setScanError(null);
    try {
      const detail = await lookupSaleForReturn(value);
      setSale(detail);
      setShowLookup(false);
    } catch (err) {
      // No matching sale: the return is cancelled here.
      setError(
        err instanceof Error
          ? err.message
          : "No sale matches this control number.",
      );
    } finally {
      setLookupBusy(false);
    }
  };

  const handleConfirmRefund = () => {
    if (!sale || !sale.returnable) return;
    router.push(portalHref(user?.role, `/sales/returned/${sale.id}`));
  };

  /**
   * Confirm a scanned code against the found sale. A match continues to
   * `/sales/returned/:id?barcode=...` where the product's data is shown and
   * can be returned to stock.
   */
  const verifyScanCode = async (raw: string): Promise<boolean> => {
    const code = raw.trim();
    if (!sale || !code) return false;

    setScanBusy(true);
    setScanError(null);
    try {
      const detail = await fetchSaleReturnDetail(sale.id);
      const match = detail.items.find(
        (item) =>
          !item.returned &&
          (item.barcode === code || item.soldBarcodes.includes(code)),
      );
      if (!match) {
        setScanError(`Barcode ${code} was not sold in Sale #${sale.id}.`);
        return false;
      }
      router.push(
        portalHref(
          user?.role,
          `/sales/returned/${sale.id}?barcode=${encodeURIComponent(code)}`,
        ),
      );
      return true;
    } catch (err) {
      setScanError(
        err instanceof Error ? err.message : "Unable to check this barcode.",
      );
      return false;
    } finally {
      setScanBusy(false);
    }
  };

  const submitScan = async (event: React.FormEvent) => {
    event.preventDefault();
    const accepted = await verifyScanCode(scanValue);
    if (accepted) playAcceptBeep();
    else playRejectBeep();
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-4">
      <div>
        <Link
          href={salesHref}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground hover:underline"
        >
          <ArrowLeftIcon className="h-3 w-3" />
          All sales
        </Link>
        <PageHeader
          title="Sale returns / refunds"
          description="Enter the receipt control number. If the sale is in the database you will see everything about it before confirming the refund."
        />
      </div>

      {(!sale || showLookup) && (
        <Card>
          <CardHeader className="p-2.5 sm:p-4">
            <CardTitle className="text-xs sm:text-sm">Find the sale</CardTitle>
          </CardHeader>
        <CardContent className="p-2.5 pt-0 sm:p-4 sm:pt-0">
          <form onSubmit={handleLookup} className="flex flex-col gap-1.5 sm:flex-row">
            <Input
              value={controlNumber}
              onChange={(event) => setControlNumber(event.target.value)}
              placeholder="Receipt control number"
              aria-label="Receipt control number"
              autoComplete="off"
              spellCheck={false}
              className="h-8 text-xs sm:max-w-xs"
              disabled={lookupBusy}
            />
            <Button
              type="submit"
              size="sm"
              isLoading={lookupBusy}
              disabled={!controlNumber.trim()}
            >
              Find sale
            </Button>
          </form>
          {error ? (
            <p
              role="alert"
              className="mt-1.5 rounded-md border border-danger/20 bg-danger/10 p-1.5 text-[11px] text-danger"
            >
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>
      )}

      {sale ? (
        <>
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 p-2.5 sm:p-4">
              <CardTitle className="text-xs sm:text-sm">Sale #{sale.id}</CardTitle>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-6 px-2 text-[10px]"
                  onClick={() => {
                    setScanOpen((open) => !open);
                    setScanError(null);
                  }}
                >
                  Scan
                </Button>
                {!showLookup ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-2 text-[10px]"
                    onClick={() => setShowLookup(true)}
                  >
                    Find another
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-2 p-2.5 pt-0 sm:p-4 sm:pt-0">
              <div className="flex flex-wrap items-center gap-1">
                <Badge
                  variant={saleStatusTone(sale.status)}
                  className="px-2 py-0 text-[9px] leading-4"
                >
                  {statusLabel(sale.status)}
                </Badge>
                {sale.paymentStatus ? (
                  <Badge
                    variant={paymentStatusTone(sale.paymentStatus)}
                    className="px-2 py-0 text-[9px] leading-4"
                  >
                    Payment: {paymentStatusLabel(sale.paymentStatus)}
                  </Badge>
                ) : null}
                <span className="text-[10px] text-muted">
                  {formatBusinessDateTime(sale.createdAt)}
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] sm:grid-cols-3 sm:text-xs">
                <div className="flex min-w-0 justify-between gap-2 sm:justify-start">
                  <dt className="shrink-0 text-muted">Customer</dt>
                  <dd className="truncate font-medium">{sale.customerFullName}</dd>
                </div>
                {sale.customerPhone ? (
                  <div className="flex min-w-0 justify-between gap-2 sm:justify-start">
                    <dt className="shrink-0 text-muted">Phone</dt>
                    <dd className="truncate">{sale.customerPhone}</dd>
                  </div>
                ) : null}
                {sale.customerEmail ? (
                  <div className="flex min-w-0 justify-between gap-2 sm:justify-start">
                    <dt className="shrink-0 text-muted">Email</dt>
                    <dd className="truncate">{sale.customerEmail}</dd>
                  </div>
                ) : null}
                {sale.customerAddress ? (
                  <div className="flex min-w-0 justify-between gap-2 sm:justify-start">
                    <dt className="shrink-0 text-muted">Address</dt>
                    <dd className="truncate">{sale.customerAddress}</dd>
                  </div>
                ) : null}
                <div className="flex min-w-0 justify-between gap-2 sm:justify-start">
                  <dt className="shrink-0 text-muted">Payment</dt>
                  <dd className="truncate">{paymentMethodLabel(sale.paymentMethod)}</dd>
                </div>
                <div className="flex min-w-0 justify-between gap-2 sm:justify-start">
                  <dt className="shrink-0 text-muted">Control #</dt>
                  <dd className="truncate font-mono">
                    {sale.controlNumber ?? "—"}
                  </dd>
                </div>
              </dl>

              {scanOpen ? (
                <div className="space-y-2 rounded-lg border border-white/[0.08] bg-black/20 p-2 sm:p-2.5">
                  <form
                    onSubmit={submitScan}
                    className="flex flex-col gap-1.5 sm:flex-row"
                  >
                    <Input
                      value={scanValue}
                      onChange={(event) => setScanValue(event.target.value)}
                      placeholder="Scan or type a sold barcode"
                      aria-label="Sold barcode"
                      autoComplete="off"
                      spellCheck={false}
                      className="h-8 text-xs sm:max-w-xs"
                      disabled={scanBusy}
                    />
                    <Button
                      type="submit"
                      size="sm"
                      isLoading={scanBusy}
                      disabled={!scanValue.trim()}
                    >
                      Confirm
                    </Button>
                  </form>
                  <BarcodeCameraScanner
                    continuous
                    beepOnScan
                    rejectBeepOnScan
                    onScan={verifyScanCode}
                    startLabel="Scan with camera"
                    activeHint="Point the camera at the sold product label."
                  />
                  {scanError ? (
                    <p
                      role="alert"
                      className="rounded-md border border-danger/20 bg-danger/10 p-1.5 text-[11px] text-danger"
                    >
                      {scanError}
                    </p>
                  ) : null}
                  <p className="text-[10px] text-muted">
                    A confirmed barcode opens the return screen with that
                    product&apos;s data.
                  </p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="p-2.5 sm:p-4">
              <CardTitle className="text-xs sm:text-sm">
                Products ({sale.items.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 p-0">
              <Table className="text-[11px] [&_th]:h-7 [&_th]:px-2 [&_th]:text-[10px] [&_td]:px-2 [&_td]:py-1.5">
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">Unit price</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Line total</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sale.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="max-w-40">
                        <p className="truncate font-medium">{item.productName}</p>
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
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(item.price)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.quantity}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatMoney(item.lineTotal)}
                      </TableCell>
                      <TableCell>
                        {item.returned ? (
                          <Badge
                            variant="success"
                            className="px-1.5 py-0 text-[9px] leading-4"
                          >
                            Returned
                          </Badge>
                        ) : (
                          <Badge
                            variant="secondary"
                            className="px-1.5 py-0 text-[9px] leading-4"
                          >
                            Pending
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <div className="space-y-0.5 border-t border-border px-2.5 pb-2.5 pt-2 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-muted">Subtotal</span>
                  <span className="tabular-nums">{formatMoney(sale.subtotal)}</span>
                </div>
                {sale.discount > 0 ? (
                  <div className="flex justify-between text-success">
                    <span>Discount</span>
                    <span className="tabular-nums">
                      −{formatMoney(sale.discount)}
                    </span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-border pt-1 text-xs font-bold">
                  <span>Grand total</span>
                  <span className="tabular-nums">
                    {formatMoney(sale.grandTotal)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col items-end gap-1.5">
            {sale.isCancelled ? (
              <p className="text-[11px] text-danger">
                This sale was already cancelled and its items restocked.
              </p>
            ) : sale.allReturned ? (
              <p className="text-[11px] text-success">
                Every product on this sale has already been returned to stock.
              </p>
            ) : null}
            <Button
              size="sm"
              variant="danger"
              onClick={handleConfirmRefund}
              disabled={!sale.returnable}
            >
              Confirm refund
            </Button>
          </div>
        </>
      ) : null}

      {!sale && !error && !lookupBusy ? (
        <EmptyState
          title="No sale selected"
          description="Type the control number printed on the receipt and press Find sale."
        />
      ) : null}
    </div>
  );
}
