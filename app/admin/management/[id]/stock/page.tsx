// Admin per-supermarket stock movements (`/admin/management/:id/stock`).
//
// Lists only this supermarket's stock movements (the API scopes by the
// products' owning supermarket), with search, IN/OUT filter, totals, and
// pagination.

"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SkeletonText } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fetchStockMovements, fetchSupermarket } from "@/lib/api";
import {
  formatBusinessDateTime,
  formatCount,
} from "@/lib/format";
import type {
  StockMovementRow,
  StockMovementsResponse,
  Supermarket,
} from "@/types/api";
import { ManagementStoreHeader } from "../../management-header";

const PAGE_SIZE = 25;

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-[#242429] p-3.5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
        {label}
      </p>
      <p className="mt-1.5 font-display text-xl font-bold leading-none tabular-nums text-white">
        {value}
      </p>
    </div>
  );
}

export default function AdminManagementStockPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [supermarket, setSupermarket] = useState<Supermarket | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [data, setData] = useState<StockMovementsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const detail = await fetchSupermarket(id);
        if (!cancelled) setSupermarket(detail.supermarket);
      } catch (err) {
        if (!cancelled) {
          setStoreError(
            err instanceof Error
              ? err.message
              : "Unable to load this supermarket.",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetchStockMovements({
          supermarketId: id,
          search: search.trim() || undefined,
          type: typeFilter || undefined,
          page,
          take: PAGE_SIZE,
        });
        if (!cancelled) setData(response);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load stock movements.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, search, typeFilter, page]);

  if (storeError) {
    return (
      <div className="mx-auto w-full max-w-[1200px] space-y-6">
        <EmptyState
          title="Supermarket not found"
          description={storeError}
          action={
            <Link href="/admin/management">
              <Button>Back to all supermarkets</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const movements: StockMovementRow[] = data?.movements ?? [];
  const pagination = data?.pagination;
  const summary = data?.summary;

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
      {supermarket ? (
        <ManagementStoreHeader supermarket={supermarket} section="stock" />
      ) : (
        <SkeletonText lines={3} />
      )}

      <div className="grid grid-cols-3 gap-3">
        <StatTile label="Units in" value={formatCount(summary?.totalIn ?? 0)} />
        <StatTile
          label="Units out"
          value={formatCount(summary?.totalOut ?? 0)}
        />
        <StatTile
          label="Net change"
          value={formatCount(summary?.netChange ?? 0)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Input
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Search by product name or barcode…"
          aria-label="Search stock movements"
          className="max-w-md"
        />
        <Select
          value={typeFilter}
          onChange={(event) => {
            setTypeFilter(event.target.value);
            setPage(1);
          }}
          aria-label="Movement type"
          className="w-44"
        >
          <option value="">All movements</option>
          <option value="IN">Stock in</option>
          <option value="OUT">Stock out</option>
        </Select>
      </div>

      {loading && movements.length === 0 ? (
        <SkeletonText lines={5} />
      ) : error ? (
        <Card>
          <CardContent className="space-y-3 p-6 text-center">
            <p className="text-sm text-danger">{error}</p>
            <Button
              variant="secondary"
              onClick={() => window.location.reload()}
            >
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : movements.length === 0 ? (
        <EmptyState
          title="No stock movements yet"
          description="Movements for this supermarket's products will appear here."
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead>Performed by</TableHead>
                  <TableHead>Sale</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.map((movement) => {
                  const incoming = movement.movementType === "IN";
                  return (
                    <TableRow key={movement.id}>
                      <TableCell className="whitespace-nowrap text-xs text-muted">
                        {formatBusinessDateTime(movement.date)}
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/admin/products/${movement.productId}`}
                          className="font-medium text-foreground hover:text-primary"
                        >
                          {movement.productName}
                        </Link>
                        <p className="text-[11px] tabular-nums text-muted">
                          {movement.barcode}
                        </p>
                      </TableCell>
                      <TableCell className="text-muted">
                        {movement.category ?? "—"}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={incoming ? "success" : "secondary"}
                        >
                          {movement.movementType}
                        </Badge>
                      </TableCell>
                      <TableCell
                        className={
                          incoming
                            ? "text-right font-semibold tabular-nums text-success"
                            : "text-right font-semibold tabular-nums text-foreground"
                        }
                      >
                        {incoming ? "+" : "−"}
                        {formatCount(movement.quantity)}
                      </TableCell>
                      <TableCell className="text-xs text-muted">
                        {movement.performedBy?.name ?? "System"}
                      </TableCell>
                      <TableCell>
                        {movement.saleId ? (
                          <Link
                            href={`/admin/sales/${movement.saleId}`}
                            className="text-xs font-medium text-primary hover:underline"
                          >
                            #{movement.saleId}
                          </Link>
                        ) : (
                          <span className="text-xs text-muted">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {pagination && pagination.pages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted">
            Page {pagination.page} of {pagination.pages} ·{" "}
            {formatCount(pagination.total)} movements
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={page >= pagination.pages || loading}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
