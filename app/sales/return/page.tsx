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
import { useAuth } from "@/components/auth/auth-provider";
import { portalHref } from "@/lib/auth/roles";
import { lookupSaleForReturn } from "@/lib/api";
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

  const handleLookup = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = controlNumber.trim();
    if (!value || lookupBusy) return;

    setLookupBusy(true);
    setError(null);
    setSale(null);
    try {
      const detail = await lookupSaleForReturn(value);
      setSale(detail);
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

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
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

      <Card>
        <CardHeader>
          <CardTitle>Find the sale</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleLookup} className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={controlNumber}
              onChange={(event) => setControlNumber(event.target.value)}
              placeholder="Receipt control number"
              aria-label="Receipt control number"
              autoComplete="off"
              spellCheck={false}
              className="sm:max-w-sm"
              disabled={lookupBusy}
            />
            <Button
              type="submit"
              isLoading={lookupBusy}
              disabled={!controlNumber.trim()}
            >
              Find sale
            </Button>
          </form>
          {error ? (
            <p
              role="alert"
              className="mt-3 rounded-md border border-danger/20 bg-danger/10 p-3 text-sm text-danger"
            >
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {sale ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Sale #{sale.id}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={saleStatusTone(sale.status)}>
                  {statusLabel(sale.status)}
                </Badge>
                {sale.paymentStatus ? (
                  <Badge variant={paymentStatusTone(sale.paymentStatus)}>
                    Payment: {paymentStatusLabel(sale.paymentStatus)}
                  </Badge>
                ) : null}
                <span className="text-xs text-muted">
                  {formatBusinessDateTime(sale.createdAt)}
                </span>
              </div>

              <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div className="flex justify-between gap-2 sm:justify-start sm:gap-2">
                  <dt className="text-muted">Customer</dt>
                  <dd className="font-medium">{sale.customerFullName}</dd>
                </div>
                {sale.customerPhone ? (
                  <div className="flex justify-between gap-2 sm:justify-start">
                    <dt className="text-muted">Phone</dt>
                    <dd>{sale.customerPhone}</dd>
                  </div>
                ) : null}
                {sale.customerEmail ? (
                  <div className="flex justify-between gap-2 sm:justify-start">
                    <dt className="text-muted">Email</dt>
                    <dd className="truncate">{sale.customerEmail}</dd>
                  </div>
                ) : null}
                {sale.customerAddress ? (
                  <div className="flex justify-between gap-2 sm:justify-start">
                    <dt className="text-muted">Address</dt>
                    <dd className="truncate">{sale.customerAddress}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-2 sm:justify-start">
                  <dt className="text-muted">Payment</dt>
                  <dd>{paymentMethodLabel(sale.paymentMethod)}</dd>
                </div>
                <div className="flex justify-between gap-2 sm:justify-start">
                  <dt className="text-muted">Control #</dt>
                  <dd className="font-mono text-xs">
                    {sale.controlNumber ?? "—"}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Products ({sale.items.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 p-0">
              <Table>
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
                      <TableCell>
                        <p className="font-medium">{item.productName}</p>
                        {item.barcode ? (
                          <p className="font-mono text-[11px] text-muted">
                            {item.barcode}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums">
                        {formatMoney(item.price)}
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums">
                        {item.quantity}
                      </TableCell>
                      <TableCell className="text-right text-sm font-semibold tabular-nums">
                        {formatMoney(item.lineTotal)}
                      </TableCell>
                      <TableCell>
                        {item.returned ? (
                          <Badge variant="success">Returned</Badge>
                        ) : (
                          <Badge variant="secondary">Pending</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <div className="space-y-1.5 border-t border-border px-6 pb-6 pt-4 text-sm">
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
                <div className="flex justify-between border-t border-border pt-2 text-base font-bold">
                  <span>Grand total</span>
                  <span className="tabular-nums">
                    {formatMoney(sale.grandTotal)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col items-end gap-2">
            {sale.isCancelled ? (
              <p className="text-sm text-danger">
                This sale was already cancelled and its items restocked.
              </p>
            ) : sale.allReturned ? (
              <p className="text-sm text-success">
                Every product on this sale has already been returned to stock.
              </p>
            ) : null}
            <Button
              size="lg"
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
