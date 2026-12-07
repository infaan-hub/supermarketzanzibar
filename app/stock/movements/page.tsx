// Stock Movement Audit Ledger (`/stock/movements`).
//
// Filterable history of every IN and OUT inventory movement with CSV export.

"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonText } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/components/auth/auth-provider";
import { SupermarketScopeSelect } from "@/components/admin/supermarket-scope-select";
import { SupermarketSummary } from "@/components/admin/supermarket-summary";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { fetchStockMovements } from "@/lib/api";
import { isAdminRole, isManagerOnlyRole, isMarketMasterRole, portalHref } from "@/lib/auth/roles";
import { formatBusinessDateTime } from "@/lib/format";
import type { StockMovementRow, StockMovementsResponse } from "@/types/api";

function exportCsv(rows: StockMovementRow[]) {
  const header = ["ID", "Date", "Type", "Product", "Barcode", "Category", "Quantity", "Sale ID", "Performed By", "Role", "Supermarket"];
  const lines = rows.map((r) =>
    [
      r.id,
      r.date,
      r.movementType,
      `"${r.productName.replace(/"/g, '""')}"`,
      r.barcode,
      `"${(r.category ?? "").replace(/"/g, '""')}"`,
      r.quantity,
      r.saleId ?? "",
      `"${(r.performedBy?.name ?? "").replace(/"/g, '""')}"`,
      r.performedBy?.role ?? "",
      `"${(r.performedBy?.supermarketName ?? "").replace(/"/g, '""')}"`,
    ].join(","),
  );
  const blob = new Blob([[header.join(","), ...lines].join("\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `stock-movements-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function StockMovementsContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialProductId = searchParams.get("productId") ?? "";

  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [productId, setProductId] = useState(initialProductId);
  const { supermarketId: scopeSupermarketId } = useSupermarketScope();
  const scopedSupermarketId =
    isAdminRole(user?.role) && scopeSupermarketId !== "all"
      ? scopeSupermarketId
      : (isManagerOnlyRole(user?.role) || isMarketMasterRole(user?.role))
        ? (user?.supermarket_id ?? undefined)
        : undefined;

  const [data, setData] = useState<StockMovementsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchStockMovements({
        search: search.trim() || undefined,
        type: type || undefined,
        productId: productId || undefined,
        start: start || undefined,
        end: end || undefined,
        supermarketId: scopedSupermarketId,
        take: 100,
      });
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load stock history.",
      );
    } finally {
      setLoading(false);
    }
  }, [search, type, productId, start, end, scopedSupermarketId]);

  useEffect(() => {
    void load();
  }, [load]);

  const movements = data?.movements ?? [];
  const summary = data?.summary;

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <SupermarketSummary />

      <PageHeader
        title="Stock Movement Ledger"
        description="Chronological record of stock adjustments, counts, and POS sales."
        actions={
          <>
            <SupermarketScopeSelect />
            <Link href={portalHref(user?.role, "/stock")}>
              <Button size="sm" variant="secondary">
                <ArrowLeftIcon className="h-3 w-3" />
                Stock &amp; Counting
              </Button>
            </Link>
            {productId && (
              <Button size="sm" variant="secondary" onClick={() => setProductId("")}>
                Clear Product Filter
              </Button>
            )}
            <Button
              size="sm"
              variant="default"
              disabled={movements.length === 0}
              onClick={() => exportCsv(movements)}
            >
              Export CSV
            </Button>
          </>
        }
      />

      {summary && (
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <Card>
            <CardContent className="p-3 sm:p-5">
              <p className="truncate text-[10px] font-medium text-muted sm:text-xs">Total Received (IN)</p>
              <p className="mt-0.5 font-display text-base font-bold text-success tabular-nums sm:mt-1 sm:text-2xl">
                +{summary.totalIn} units
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3 sm:p-5">
              <p className="truncate text-[10px] font-medium text-muted sm:text-xs">Total Issued (OUT)</p>
              <p className="mt-0.5 font-display text-base font-bold text-warning tabular-nums sm:mt-1 sm:text-2xl">
                −{summary.totalOut} units
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3 sm:p-5">
              <p className="truncate text-[10px] font-medium text-muted sm:text-xs">Net Change</p>
              <p className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums sm:mt-1 sm:text-2xl">
                {summary.netChange >= 0 ? "+" : ""}
                {summary.netChange} units
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Input
          placeholder="Search product or barcode…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="col-span-2 h-10 text-sm lg:col-span-1"
        />
        <Select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="h-10 px-2.5 text-xs sm:text-sm"
        >
          <option value="">All Movement Types</option>
          <option value="IN">Stock IN only</option>
          <option value="OUT">Stock OUT only</option>
        </Select>
        <Input
          type="date"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          aria-label="Start date"
          className="h-10 px-2.5 text-xs sm:text-sm"
        />
        <Input
          type="date"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
          aria-label="End date"
          className="h-10 px-2.5 text-xs sm:text-sm"
        />
      </div>

      {loading && !data ? (
        <div className="h-72 rounded-lg border border-border p-6">
          <SkeletonText lines={6} />
        </div>
      ) : error ? (
        <EmptyState
          title="Unable to load movements"
          description={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Try again
            </Button>
          }
        />
      ) : movements.length === 0 ? (
        <EmptyState
          title="No movements found"
          description="No stock movements match your filters."
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-background shadow-sm">
          <Table className="min-w-[560px] text-xs sm:min-w-full sm:text-sm">
            <TableHeader>
              <TableRow>
                <TableHead className="h-8 px-2 text-[10px] sm:h-10 sm:px-4 sm:text-xs">Product</TableHead>
                <TableHead className="h-8 px-2 text-[10px] sm:h-10 sm:px-4 sm:text-xs">Barcode</TableHead>
                <TableHead className="h-8 px-2 text-[10px] sm:h-10 sm:px-4 sm:text-xs">Type</TableHead>
                <TableHead className="h-8 px-2 text-right text-[10px] sm:h-10 sm:px-4 sm:text-xs">Quantity</TableHead>
                <TableHead className="h-8 px-2 text-[10px] sm:h-10 sm:px-4 sm:text-xs">Reference</TableHead>
                <TableHead className="h-8 px-2 text-[10px] sm:h-10 sm:px-4 sm:text-xs">Performed By</TableHead>
                <TableHead className="h-8 px-2 text-right text-[10px] sm:h-10 sm:px-4 sm:text-xs">Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {movements.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="px-2 py-2 sm:px-4 sm:py-3">
                    <Link
                      href={`/products/${m.productId}`}
                      className="text-[11px] font-medium whitespace-nowrap text-primary hover:underline sm:text-sm"
                    >
                      {m.productName}
                    </Link>
                    {m.category && (
                      <p className="text-[9px] whitespace-nowrap text-muted sm:text-xs">{m.category}</p>
                    )}
                  </TableCell>
                  <TableCell className="px-2 py-2 font-mono text-[9px] whitespace-nowrap text-muted sm:px-4 sm:py-3 sm:text-xs">
                    {m.barcode}
                  </TableCell>
                  <TableCell className="px-2 py-2 sm:px-4 sm:py-3">
                    <Badge
                      variant={m.movementType === "IN" ? "success" : "warning"}
                    >
                      {m.movementType === "IN" ? "IN" : "OUT"}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-2 py-2 text-right text-[11px] font-semibold whitespace-nowrap tabular-nums sm:px-4 sm:py-3 sm:text-sm">
                    {m.movementType === "IN" ? "+" : "−"}
                    {m.quantity}
                  </TableCell>
                  <TableCell className="px-2 py-2 text-[11px] whitespace-nowrap text-muted sm:px-4 sm:py-3 sm:text-sm">
                    {m.saleId ? (
                      <Link
                        href={`/sales/${m.saleId}`}
                        className="text-primary hover:underline"
                      >
                        Sale #{m.saleId}
                      </Link>
                    ) : (
                      "Stock terminal"
                    )}
                  </TableCell>
                  <TableCell className="px-2 py-2 sm:px-4 sm:py-3">
                    {m.performedBy ? (
                      <div>
                        <p className="text-[11px] font-medium whitespace-nowrap text-foreground sm:text-sm">
                          {m.performedBy.name}
                        </p>
                        <p className="text-[9px] whitespace-nowrap text-muted sm:text-xs">
                          {m.performedBy.role === "manager"
                            ? "Manager"
                            : m.performedBy.role === "marketmaster"
                              ? "Marketmaster"
                              : m.performedBy.role === "admin"
                                ? "Admin"
                                : "Staff"}
                          {m.performedBy.supermarketName
                            ? ` · ${m.performedBy.supermarketName}`
                            : ""}
                        </p>
                      </div>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </TableCell>
                  <TableCell className="px-2 py-2 text-right text-[9px] whitespace-nowrap text-muted sm:px-4 sm:py-3 sm:text-xs">
                    {formatBusinessDateTime(m.date)}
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

export default function StockMovementsPage() {
  return (
    <Suspense fallback={null}>
      <StockMovementsContent />
    </Suspense>
  );
}
