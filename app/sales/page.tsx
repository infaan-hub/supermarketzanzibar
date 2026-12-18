// Sales page.
//
// Filterable order history with direct links to Sale Detail and
// database-backed Receipt Reprints.

"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { SkeletonText } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { BarcodeCameraScanner } from "@/components/barcode-camera-scanner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useSales } from "@/hooks/useSales";
import { useAuth } from "@/components/auth/auth-provider";
import { isAdminRole, isManagerOnlyRole, isMarketMasterRole, portalHref } from "@/lib/auth/roles";
import { SupermarketScopeSelect } from "@/components/admin/supermarket-scope-select";
import { SupermarketSummary } from "@/components/admin/supermarket-summary";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { fetchSaleReturnDetail } from "@/lib/api";
import { playAcceptBeep, playRejectBeep } from "@/lib/pos-beeps";
import type { Sale } from "@/types/api";
import {
  formatBusinessDate,
  formatBusinessDateTime,
  formatMoney,
  paymentMethodLabel,
  saleStatusTone,
  statusLabel,
} from "@/lib/format";

const STATUS_OPTIONS = [
  { value: "", label: "All Statuses" },
  { value: "completed", label: "Completed" },
  { value: "payment_confirmed", label: "Payment Confirmed" },
  { value: "pending_payment", label: "Pending Payment" },
  { value: "processing", label: "Processing" },
  { value: "cancelled", label: "Cancelled" },
];

const METHOD_OPTIONS = [
  { value: "", label: "All Methods" },
  { value: "cash", label: "Cash" },
  { value: "mobile_money", label: "Mobile Money" },
  { value: "card", label: "Card" },
  { value: "bank_transfer", label: "Bank Transfer" },
];

export default function SalesPage() {
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");
  const { supermarketId: scopeSupermarketId } = useSupermarketScope();

  // Barcode scan panel for one sale: a scanned sold label opens the return
  // screen with that product's data already pulled in.
  const [scanSale, setScanSale] = useState<Sale | null>(null);
  const [scanValue, setScanValue] = useState("");
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const copyControlNumber = async (sale: Sale) => {
    const controlNumber = sale.controlNumber?.trim();
    if (!controlNumber) return;
    try {
      await navigator.clipboard.writeText(controlNumber);
      toast.success(`Control number ${controlNumber} copied.`);
    } catch {
      // Fallback for browsers without the async clipboard API.
      const area = document.createElement("textarea");
      area.value = controlNumber;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      let copied = false;
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      }
      document.body.removeChild(area);
      if (copied) toast.success(`Control number ${controlNumber} copied.`);
      else toast.error("Unable to copy the control number.");
    }
  };

  const openScan = (sale: Sale) => {
    setScanSale(sale);
    setScanValue("");
    setScanError(null);
  };

  const closeScan = () => {
    setScanSale(null);
    setScanValue("");
    setScanError(null);
  };

  /**
   * Confirm a scanned code against the selected sale. A match continues to
   * `/sales/returned/:id?barcode=...` where the product's data is shown and
   * can be returned to stock.
   */
  const verifyScanCode = async (raw: string): Promise<boolean> => {
    const sale = scanSale;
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

  const { data, loading, error, refresh } = useSales({
    status: statusFilter || undefined,
    method: methodFilter || undefined,
    supermarketId:
      isAdminRole(user?.role) && scopeSupermarketId !== "all"
        ? scopeSupermarketId
        : (isMarketMasterRole(user?.role) || isManagerOnlyRole(user?.role))
          ? (user?.supermarket_id ?? undefined)
          : undefined,
  });

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-6">
        <SkeletonText lines={2} className="w-[40%]" />
        <div className="h-80 rounded-lg border border-border bg-background p-6">
          <SkeletonText lines={6} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-6">
        <h1 className="font-display text-2xl font-bold text-foreground">
          Sales
        </h1>
        <EmptyState
          title="Unable to load sales"
          description={error.message}
          action={
            <Button variant="secondary" onClick={refresh}>
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  const sales = data?.sales ?? [];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <SupermarketScopeSelect />
      <SupermarketBrand />
      <SupermarketSummary />

      <PageHeader
        title="Sales"
        description="Completed and pending POS orders. Select any order to inspect items, process refunds, or reprint its receipt."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={portalHref(user?.role, "/sales/return")}>
              <Button size="sm" variant="secondary">
                Sale returns/refunds
              </Button>
            </Link>
            <Link href="/pos">
              <Button size="sm">+ New Sale</Button>
            </Link>
          </div>
        }
      />

      <div className="flex flex-col gap-2.5 sm:flex-row">
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="sm:w-48"
        >
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        <Select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="sm:w-44"
        >
          {METHOD_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </div>

      {scanSale ? (
        <Card>
          {/* Plain div: CardContent's base pt-0 would thin the top edge. */}
          <div className="space-y-2.5 p-2.5 sm:space-y-3 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground sm:text-sm">
                Scan labels · Sale #{scanSale.id}
              </p>
              <button
                type="button"
                onClick={closeScan}
                className="text-[10px] font-semibold text-muted transition-colors hover:text-danger sm:text-xs"
              >
                Close
              </button>
            </div>
            <form onSubmit={submitScan} className="flex flex-col gap-1.5 sm:flex-row">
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
            <p className="text-[10px] text-muted sm:text-xs">
              A confirmed barcode opens the return screen with that
              product&apos;s data.
            </p>
          </div>
        </Card>
      ) : null}

      {sales.length === 0 ? (
        <EmptyState
          title="No matching sales"
          description="No orders match your current filters."
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-background shadow-sm">
          <Table className="min-w-[340px] text-[10px] sm:min-w-full sm:text-sm">
            <TableHeader>
              <TableRow>
                <TableHead className="h-7 px-1.5 text-[9px] sm:h-10 sm:px-4 sm:text-xs">Order</TableHead>
                <TableHead className="h-7 px-1.5 text-[9px] sm:h-10 sm:px-4 sm:text-xs">Customer</TableHead>
                <TableHead className="hidden h-7 px-1.5 text-[9px] sm:table-cell sm:h-10 sm:px-4 sm:text-xs">Control #</TableHead>
                <TableHead className="h-7 px-1.5 text-right text-[9px] sm:h-10 sm:px-4 sm:text-xs">Total</TableHead>
                <TableHead className="h-7 px-1.5 text-[9px] sm:h-10 sm:px-4 sm:text-xs">Payment</TableHead>
                <TableHead className="h-7 px-1.5 text-[9px] sm:h-10 sm:px-4 sm:text-xs">Status</TableHead>
                <TableHead className="h-7 px-1.5 text-right text-[9px] sm:h-10 sm:px-4 sm:text-xs">Date</TableHead>
                <TableHead className="h-7 px-1.5 text-right text-[9px] sm:h-10 sm:px-4 sm:text-xs">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sales.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="px-1.5 py-1.5 font-mono text-[10px] font-semibold whitespace-nowrap sm:px-4 sm:py-3 sm:text-sm">
                    <Link
                      href={`/sales/${s.id}`}
                      className="text-primary hover:underline"
                    >
                      #{s.id}
                    </Link>
                  </TableCell>
                  <TableCell className="max-w-[72px] truncate px-1.5 py-1.5 text-[10px] sm:max-w-none sm:px-4 sm:py-3 sm:text-sm">
                    {s.customerFullName || "Walk-in Customer"}
                  </TableCell>
                  <TableCell className="hidden px-2 py-2 font-mono text-[10px] whitespace-nowrap text-muted sm:table-cell sm:px-4 sm:py-3 sm:text-xs">
                    {s.controlNumber ?? "—"}
                  </TableCell>
                  <TableCell className="px-1.5 py-1.5 text-right text-[10px] font-semibold whitespace-nowrap tabular-nums sm:px-4 sm:py-3 sm:text-sm">
                    {formatMoney(s.grandTotal)}
                  </TableCell>
                  <TableCell className="px-1.5 py-1.5 text-[10px] whitespace-nowrap text-muted sm:px-4 sm:py-3 sm:text-sm">
                    {paymentMethodLabel(s.paymentMethod)}
                  </TableCell>
                  <TableCell className="px-1.5 py-1.5 text-[10px] sm:px-4 sm:py-3 sm:text-sm">
                    <Badge variant={saleStatusTone(s.status)}>
                      {statusLabel(s.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-1.5 py-1.5 text-right text-[9px] whitespace-nowrap text-muted sm:px-4 sm:py-3 sm:text-xs">
                    <span className="sm:hidden">{formatBusinessDate(s.createdAt)}</span>
                    <span className="hidden sm:inline">{formatBusinessDateTime(s.createdAt)}</span>
                  </TableCell>
                  <TableCell className="px-1.5 py-1.5 text-right sm:px-4 sm:py-3">
                    <div className="flex flex-wrap justify-end gap-1 sm:gap-2">
                      <Link
                        href={`/sales/${s.id}`}
                        className="text-[10px] font-medium whitespace-nowrap text-primary hover:underline sm:text-xs"
                      >
                        Details
                      </Link>
                      <Link
                        href={`/receipt/${s.id}`}
                        className="text-[10px] font-medium whitespace-nowrap text-foreground hover:underline sm:text-xs"
                      >
                        Receipt
                      </Link>
                      {s.controlNumber ? (
                        <button
                          type="button"
                          onClick={() => void copyControlNumber(s)}
                          className="text-[10px] font-medium whitespace-nowrap text-muted hover:text-foreground hover:underline sm:text-xs"
                        >
                          Copy
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => openScan(s)}
                        className="text-[10px] font-medium whitespace-nowrap text-[#4CAF50] hover:underline sm:text-xs"
                      >
                        Scan
                      </button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
