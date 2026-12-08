// Stock Movement Audit Ledger (`/stock/movements`).
//
// Filterable history of every IN and OUT inventory movement with a premium
// PDF export carrying Marketplace Zanzibar and store branding.

"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { ArrowLeftIcon, DownloadIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonText } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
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
import {
  fetchMovementStaff,
  fetchPublicSupermarket,
  fetchStockMovements,
} from "@/lib/api";
import {
  isAdminRole,
  isManagerOnlyRole,
  isMarketMasterRole,
  portalHref,
  roleLabel,
} from "@/lib/auth/roles";
import { formatBusinessDateTime } from "@/lib/format";
import type {
  MovementStaffOption,
  StockMovementRow,
  StockMovementsResponse,
} from "@/types/api";

const EXPORT_PAGE_SIZE = 200;
// Keeps a single export responsive while still covering realistic ledgers.
// The PDF notes when the cap is reached so the user can narrow the filters.
const EXPORT_MAX_ROWS = 1000;

type MovementQuery = NonNullable<Parameters<typeof fetchStockMovements>[0]>;

const INPUT_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

function prettyDateInput(value: string): string {
  if (!value) return "";
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return value;
  return INPUT_DATE_FORMAT.format(parsed);
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "store"
  );
}

/** All filtered rows (up to the export cap), paged through the API. */
async function fetchMovementsForExport(
  base: MovementQuery,
): Promise<{ movements: StockMovementRow[]; total: number }> {
  const first = await fetchStockMovements({
    ...base,
    page: 1,
    take: EXPORT_PAGE_SIZE,
  });
  const movements = [...first.movements];
  const total = first.pagination.total;
  const pages = Math.ceil(total / EXPORT_PAGE_SIZE);

  for (
    let page = 2;
    page <= pages && movements.length < EXPORT_MAX_ROWS;
    page += 1
  ) {
    const next = await fetchStockMovements({
      ...base,
      page,
      take: EXPORT_PAGE_SIZE,
    });
    if (next.movements.length === 0) break;
    movements.push(...next.movements);
  }

  return { movements: movements.slice(0, EXPORT_MAX_ROWS), total };
}

async function fetchAssetBytes(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, { cache: "force-cache" });
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Load any store photo (PNG/JPEG/WebP/GIF) into PNG bytes at a print-friendly
 * size, since pdf-lib only embeds PNG/JPEG and canvas covers the rest.
 */
async function fetchImageAsPng(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, { cache: "force-cache" });
    if (!response.ok) return null;
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);

    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error("Store image failed to load."));
        element.src = objectUrl;
      });
      const sourceWidth = image.naturalWidth || 1;
      const sourceHeight = image.naturalHeight || 1;
      const scale = Math.min(1, 640 / Math.max(sourceWidth, sourceHeight));
      const width = Math.max(1, Math.round(sourceWidth * scale));
      const height = Math.max(1, Math.round(sourceHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(image, 0, 0, width, height);

      const base64 = canvas.toDataURL("image/png").split(",")[1];
      if (!base64) return null;
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      return bytes;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

function StockMovementsContent() {
  const { user } = useAuth();
  const toast = useToast();
  const searchParams = useSearchParams();
  const initialProductId = searchParams.get("productId") ?? "";

  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [staffFilter, setStaffFilter] = useState("");
  const [staffOptions, setStaffOptions] = useState<MovementStaffOption[]>([]);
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
  const [exportingPdf, setExportingPdf] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchStockMovements({
        search: search.trim() || undefined,
        type: type || undefined,
        performedById: staffFilter || undefined,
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
  }, [search, type, staffFilter, productId, start, end, scopedSupermarketId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Assigned managers/marketmasters for the staff filter, scoped like the
  // ledger itself (own supermarket for store staff). Changing scope
  // resets the staff filter.
  useEffect(() => {
    let cancelled = false;
    setStaffFilter("");
    fetchMovementStaff(scopedSupermarketId)
      .then((res) => {
        if (!cancelled) setStaffOptions(res.staff);
      })
      .catch(() => {
        if (!cancelled) setStaffOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [scopedSupermarketId]);

  const movements = data?.movements ?? [];
  const summary = data?.summary;

  const exportPdf = useCallback(async () => {
    if (movements.length === 0 || exportingPdf) return;
    setExportingPdf(true);
    const generatedAt = new Date();

    try {
      const query: MovementQuery = {
        search: search.trim() || undefined,
        type: type || undefined,
        performedById: staffFilter || undefined,
        productId: productId || undefined,
        start: start || undefined,
        end: end || undefined,
        supermarketId: scopedSupermarketId,
      };

      const [{ movements: exportMovements, total }, logoPng] =
        await Promise.all([
          fetchMovementsForExport(query),
          fetchAssetBytes("/logo-mark.png"),
        ]);

      if (exportMovements.length === 0) {
        throw new Error("No stock movements match your filters.");
      }

      const storeId = scopedSupermarketId ?? user?.supermarket_id ?? undefined;
      let store: {
        name: string;
        location: string;
        phone: string;
        imagePng: Uint8Array | null;
      } | null = null;

      if (storeId) {
        try {
          const response = await fetchPublicSupermarket(storeId);
          const supermarket = response.supermarket;
          store = {
            name: supermarket.name,
            location: supermarket.location,
            phone: supermarket.phone,
            imagePng: supermarket.image_url
              ? await fetchImageAsPng(supermarket.image_url)
              : null,
          };
        } catch {
          // Keep the export working with text-only store details.
          store = {
            name:
              exportMovements.find((movement) => movement.supermarketName)
                ?.supermarketName ?? "Your store",
            location: "",
            phone: "",
            imagePng: null,
          };
        }
      }

      const staffName = staffOptions.find(
        (option) => option.id === staffFilter,
      )?.name;
      const dateLabel =
        start || end
          ? `${prettyDateInput(start) || "Beginning"} to ${
              prettyDateInput(end) || "Today"
            }`
          : "All dates";
      const focus = [
        search.trim() ? `search "${search.trim()}"` : "",
        productId ? "single product" : "",
      ]
        .filter(Boolean)
        .join(" · ");

      const filters = [
        `Type: ${
          type === "IN"
            ? "Stock IN only"
            : type === "OUT"
              ? "Stock OUT only"
              : "All movement types"
        }`,
        `Staff: ${staffName ?? (staffFilter ? "Selected staff" : "All staff")}`,
        `Dates: ${dateLabel}`,
      ];
      if (focus) filters.push(`Focus: ${focus}`);

      const { renderStockMovementsPdf } = await import(
        "@/lib/stock-movements-pdf"
      );
      const bytes = await renderStockMovementsPdf({
        movements: exportMovements,
        movementsTotal: total,
        store,
        filters,
        generatedAt,
        logoPng,
      });

      const blob = new Blob([new Uint8Array(bytes)], {
        type: "application/pdf",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `stock-movements-${slugify(
        store?.name ?? "all-stores",
      )}-${generatedAt.toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success("Stock movement PDF downloaded.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Unable to export stock movements.",
      );
    } finally {
      setExportingPdf(false);
    }
  }, [
    exportingPdf,
    movements.length,
    productId,
    scopedSupermarketId,
    search,
    staffFilter,
    staffOptions,
    start,
    end,
    toast,
    type,
    user?.supermarket_id,
  ]);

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
              className="min-w-[7rem]"
              aria-label={exportingPdf ? "Preparing PDF" : "Export PDF"}
              disabled={movements.length === 0}
              isLoading={exportingPdf}
              onClick={() => void exportPdf()}
            >
              <DownloadIcon className="h-3 w-3" />
              Export PDF
            </Button>
          </>
        }
      />

      {summary && (
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <Card>
            <CardContent className="p-3 pt-3 sm:p-5 sm:pt-5">
              <p className="truncate text-[10px] font-medium text-muted sm:text-xs">Total Received (IN)</p>
              <p className="mt-0.5 font-display text-base font-bold text-success tabular-nums sm:mt-1 sm:text-2xl">
                +{summary.totalIn} units
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3 pt-3 sm:p-5 sm:pt-5">
              <p className="truncate text-[10px] font-medium text-muted sm:text-xs">Total Issued (OUT)</p>
              <p className="mt-0.5 font-display text-base font-bold text-warning tabular-nums sm:mt-1 sm:text-2xl">
                −{summary.totalOut} units
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3 pt-3 sm:p-5 sm:pt-5">
              <p className="truncate text-[10px] font-medium text-muted sm:text-xs">Net Change</p>
              <p className="mt-0.5 font-display text-base font-bold text-foreground tabular-nums sm:mt-1 sm:text-2xl">
                {summary.netChange >= 0 ? "+" : ""}
                {summary.netChange} units
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Search and filters in one bar (same style as the products search
          bar): filters sit inside the bar under the search on phones and
          join the row on desktop. */}
      <div className="rounded-[26px] border border-white/10 bg-[#141416] p-2 sm:rounded-full sm:p-1.5 lg:flex lg:items-center lg:gap-2">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Input
            placeholder="Search product or barcode…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 w-full border-transparent bg-transparent pl-4 pr-11 text-base text-white shadow-none placeholder:text-[#71717a] focus-visible:border-transparent focus-visible:ring-0 sm:text-sm"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-[#48484f] text-white"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
          </span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-2 lg:contents lg:mt-0 lg:border-0 lg:pt-0">
          <div className="min-w-0 lg:w-44 lg:shrink-0">
            <Select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="h-10 w-full pl-2.5 pr-7 text-xs sm:h-11 sm:pl-4 sm:pr-9 sm:text-sm"
              aria-label="Filter by movement type"
            >
              <option value="">All Movement Types</option>
              <option value="IN">Stock IN only</option>
              <option value="OUT">Stock OUT only</option>
            </Select>
          </div>
          <div className="min-w-0 lg:w-52 lg:shrink-0">
            <Select
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="h-10 w-full pl-2.5 pr-7 text-xs sm:h-11 sm:pl-4 sm:pr-9 sm:text-sm"
              aria-label="Filter by staff member"
            >
              <option value="">All Staff</option>
              {staffOptions.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name} · {roleLabel(person.role)}
                  {!scopedSupermarketId && person.supermarketName
                    ? ` · ${person.supermarketName}`
                    : ""}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-0 lg:w-40 lg:shrink-0">
            <Input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              aria-label="Start date"
              className="h-10 w-full px-2.5 text-xs sm:h-11 sm:text-sm"
            />
          </div>
          <div className="min-w-0 lg:w-40 lg:shrink-0">
            <Input
              type="date"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              aria-label="End date"
              className="h-10 w-full px-2.5 text-xs sm:h-11 sm:text-sm"
            />
          </div>
        </div>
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
