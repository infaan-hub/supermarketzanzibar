// Sales page.
//
// Filterable order history with direct links to Sale Detail and
// database-backed Receipt Reprints.

"use client";

import { useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { SkeletonText } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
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
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");
  const { supermarketId: scopeSupermarketId } = useSupermarketScope();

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
                    <div className="flex flex-col items-start gap-0.5">
                      <Badge variant={saleStatusTone(s.status)}>
                        {statusLabel(s.status)}
                      </Badge>
                      {(s.returnedLines ?? 0) > 0 ? (
                        (s.returnedLines ?? 0) >= (s.itemsCount ?? 0) ? (
                          <Badge
                            variant="danger"
                            className="px-1.5 py-0 text-[8px] leading-3 sm:px-2 sm:text-[10px] sm:leading-4"
                          >
                            Returned
                          </Badge>
                        ) : (
                          <Badge
                            variant="warning"
                            className="px-1.5 py-0 text-[8px] leading-3 sm:px-2 sm:text-[10px] sm:leading-4"
                          >
                            Partially returned
                          </Badge>
                        )
                      ) : null}
                    </div>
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
