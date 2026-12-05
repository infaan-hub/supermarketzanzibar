// Unified Marketplace Point of Sale (POS) terminal.
//
// Catalogue browsing with search and category filters, barcode scan-to-cart,
// and the order ticket panel. Card and table views share one flat visual
// language with the dedicated Market/Manager POS workflows.

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { SkeletonText } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { CloseIcon, StarIcon, ArrowDownIcon, ArrowRightIcon } from "@/components/ui/icons";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BarcodeCameraScanner } from "@/components/barcode-camera-scanner";
import { useAuth } from "@/components/auth/auth-provider";
import { useProducts } from "@/hooks/useProducts";
import { useCategories } from "@/hooks/useCategories";
import { useCustomers } from "@/hooks/useCustomers";
import { usePosCart } from "@/hooks/usePosCart";
import { isAdminRole, normalizeRole, portalHref } from "@/lib/auth/roles";
import { formatBusinessDateTime, formatMoney } from "@/lib/format";
import { fetchStockMovements, fetchSupermarkets } from "@/lib/api";
import type { StockMovementRow, Supermarket } from "@/types/api";
import { cn } from "@/lib/utils";

type OrderFulfillmentMode = "delivery" | "dine_in" | "takeaway";

export default function PosPage() {
  const router = useRouter();
  const { user } = useAuth();
  const isViewOnly = isAdminRole(user?.role);
  // Manager and admin POS are catalogue views: the checkout ticket lives in
  // the dedicated shopping-cart page for these roles.
  const hideOrderTicket =
    isViewOnly || normalizeRole(user?.role) === "manager";
  const { data, loading, error, refresh } = useProducts({ take: 200 });
  const { data: categoriesData } = useCategories();
  const { data: customersData } = useCustomers({ take: 100 });
  const cart = usePosCart();

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [fulfillmentMode, setFulfillmentMode] =
    useState<OrderFulfillmentMode>("delivery");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [posLogFilter, setPosLogFilter] = useState<
    "all" | "activity" | "in_stock" | "low_stock"
  >("all");
  const [posLogSearch, setPosLogSearch] = useState("");
  // Admin POS Log is scoped to a supermarket: activity comes from stock
  // movements performed by that supermarket's managers/marketmasters.
  const [supermarkets, setSupermarkets] = useState<Supermarket[]>([]);
  const [selectedSupermarketId, setSelectedSupermarketId] = useState("all");
  const [adminMovements, setAdminMovements] = useState<StockMovementRow[]>([]);
  const [adminMovementsLoading, setAdminMovementsLoading] = useState(false);
  const [adminMovementsError, setAdminMovementsError] = useState<
    string | null
  >(null);

  useEffect(() => {
    if (!isViewOnly) return;
    setPosLogFilter("activity");
  }, [isViewOnly]);

  useEffect(() => {
    if (!isViewOnly) return;
    let cancelled = false;
    fetchSupermarkets()
      .then((response) => {
        if (!cancelled) setSupermarkets(response.supermarkets);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isViewOnly]);

  useEffect(() => {
    if (!isViewOnly) return;
    let cancelled = false;
    setAdminMovementsLoading(true);
    setAdminMovementsError(null);
    fetchStockMovements({
      supermarketId:
        selectedSupermarketId === "all" ? undefined : selectedSupermarketId,
      take: 100,
    })
      .then((response) => {
        if (!cancelled) setAdminMovements(response.movements);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setAdminMovementsError(
            err instanceof Error
              ? err.message
              : "Unable to load supermarket activity.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setAdminMovementsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isViewOnly, selectedSupermarketId]);

  const selectedSupermarket =
    supermarkets.find((s) => s.id === selectedSupermarketId) ?? null;

  const visibleAdminMovements = useMemo(() => {
    const q = posLogSearch.trim().toLowerCase();
    if (!q) return adminMovements;
    return adminMovements.filter(
      (entry) =>
        entry.productName.toLowerCase().includes(q) ||
        entry.barcode.toLowerCase().includes(q) ||
        (entry.performedBy?.name ?? "").toLowerCase().includes(q),
    );
  }, [adminMovements, posLogSearch]);

  const products = useMemo(() => data?.products ?? [], [data]);
  const categories = useMemo(
    () => categoriesData?.categories ?? [],
    [categoriesData],
  );
  const customers = useMemo(
    () => customersData?.customers ?? [],
    [customersData],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory && p.category?.id !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.barcode ?? "").toLowerCase().includes(q) ||
        (p.category?.name ?? "").toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedCategory]);

  const handleScanSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const added = await cart.addBarcodeToCart(cart.scanValue);
      if (added) {
        cart.setScanValue("");
        requestAnimationFrame(() => cart.scanInputRef.current?.focus());
      }
    },
    [cart],
  );

  const handleCameraScan = useCallback(
    async (barcode: string) => {
      await cart.addBarcodeToCart(barcode);
    },
    [cart],
  );

  const handleSelectCustomer = (customerId: string) => {
    if (!customerId) {
      cart.setCustomer({
        customerId: null,
        fullName: "",
        email: "",
        phone: "",
        address: "",
      });
      return;
    }
    const found = customers.find((c) => c.id === customerId);
    if (!found) return;
    cart.setCustomer({
      customerId: found.id,
      fullName: found.name,
      email: found.email.endsWith(".local") ? "" : found.email,
      phone: found.phone,
      address: found.address,
    });
  };

  const handleCompleteSale = async () => {
    const receipt = await cart.handleCheckout();
    if (receipt?.saleId) {
      refresh();
      router.push(
        portalHref(
          user?.role,
          `/receipt/${encodeURIComponent(receipt.saleId)}`,
        ),
      );
    } else if (receipt) {
      refresh();
      router.push(portalHref(user?.role, "/receipt"));
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-6">
        <SkeletonText lines={2} className="w-[40%]" />
        <div
          className={cn(
            "grid gap-6",
            !hideOrderTicket &&
              "xl:grid-cols-[minmax(0,1.55fr)_380px]",
          )}
        >
          <div className="h-[540px] rounded-2xl border border-border bg-background p-6">
            <SkeletonText lines={8} />
          </div>
          {!hideOrderTicket && (
            <div className="h-[540px] rounded-2xl border border-border bg-background p-6">
              <SkeletonText lines={8} />
            </div>
          )}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-6">
        <h1 className="font-display text-2xl font-bold text-white">
          Marketplace POS
        </h1>
        <EmptyState
          title="Unable to load products"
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

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <div
        className={cn(
          "grid grid-cols-1 gap-6",
          !hideOrderTicket &&
            "xl:grid-cols-[minmax(0,1.58fr)_390px] xl:items-start",
        )}
      >
        {/* LEFT: Pill Search, Barcode Scanner, Circular Categories & Floating Product Cards.
            Hidden for admin view-only — admins land directly on the POS Log below. */}
        {!isViewOnly && (
        <div className="space-y-6">
          {/* Top Pill Search Bar + Quick Links */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex flex-1 items-center">
              <Input
                placeholder="Search Marketplace products, categories, or barcode…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-11 w-full rounded-full border-white/10 bg-[#141416] pr-12 pl-5 text-sm text-white placeholder:text-[#71717a]"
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

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={viewMode === "cards" ? "default" : "secondary"}
                onClick={() =>
                  setViewMode((v) => (v === "cards" ? "table" : "cards"))
                }
              >
                {viewMode === "cards" ? "Table View" : "Cards View"}
              </Button>
              <Link href={portalHref(user?.role, "/shopping-cart")}>
                <Button size="sm" variant="secondary">
                  Full Cart ({cart.itemCount})
                </Button>
              </Link>
              <Link href={portalHref(user?.role, "/sales")}>
                <Button size="sm" variant="secondary">
                  Orders <ArrowRightIcon className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
          </div>

          {/* Barcode & Pickup QR Scanner Bar (Hidden in Admin View-Only Mode) */}
          {!isViewOnly ? (
            <Card>
              <CardContent className="space-y-3 p-4">
                <form
                  onSubmit={handleScanSubmit}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center"
                >
                  <Input
                    id="barcode-scan"
                    ref={cart.scanInputRef}
                    value={cart.scanValue}
                    onChange={(e) => cart.setScanValue(e.target.value)}
                    placeholder="Scan barcode or Express Pickup QR (SZPICK1:…) and press Enter…"
                    autoComplete="off"
                    spellCheck={false}
                    autoFocus
                    disabled={cart.scanning || cart.checkingOut}
                    className="flex-1"
                  />
                  <div className="flex items-center gap-2">
                    <Button
                      type="submit"
                      disabled={
                        !cart.scanValue.trim() ||
                        cart.scanning ||
                        cart.checkingOut
                      }
                    >
                      {cart.scanning ? "Looking…" : "+ Scan Add"}
                    </Button>
                    <BarcodeCameraScanner
                      continuous
                      disabled={cart.checkingOut}
                      startLabel="Camera Scan"
                      onScan={handleCameraScan}
                    />
                  </div>
                </form>
                {cart.scanError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-danger/30 bg-danger/15 px-3.5 py-2 text-xs text-danger"
                  >
                    {cart.scanError}
                  </div>
                )}
                {cart.scanSuccess && (
                  <div
                    role="status"
                    className="rounded-xl border border-[#4CAF50]/30 bg-[#4CAF50]/15 px-3.5 py-2 text-xs text-[#4CAF50]"
                  >
                    {cart.scanSuccess}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#4CAF50]/30 bg-[#4CAF50]/10 px-4 py-3 text-xs text-white">
              <div>
                <span className="font-bold text-[#4CAF50]">
                  Admin POS Supervision &amp; Added Products Log ·{" "}
                </span>
                Viewing all {products.length} products registered in POS and
                live POS log events (View-Only mode).
              </div>
              <a
                href="#pos-added-products-log"
                className="rounded-full bg-[#4CAF50] px-3.5 py-1 font-semibold text-white hover:bg-[#43A047]"
              >
                Jump to POS Log ({products.length}) <ArrowDownIcon className="h-3.5 w-3.5" />
              </a>
            </div>
          )}

          {/* Circular Categories Row matching reference */}
          {categories.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">
                    Categories
                  </h2>
                  <p className="text-xs text-muted">
                    <span className="font-semibold text-[#4CAF50]">
                      {categories.length}+ New
                    </span>{" "}
                    Categories added this week
                  </p>
                </div>
                <Link
                  href={portalHref(user?.role, "/categories")}
                  className="group inline-flex items-center gap-2 text-xs font-semibold text-white hover:text-[#4CAF50]"
                >
                  <span>View More</span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#48484f] text-white group-hover:bg-[#4CAF50]">
                    ›
                  </span>
                </Link>
              </div>

              <div className="flex items-center gap-3.5 overflow-x-auto pb-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategory("")}
                  className="flex shrink-0 flex-col items-center gap-1.5 cursor-pointer"
                >
                  <span
                    className={cn(
                      "flex h-16 w-16 items-center justify-center rounded-full bg-[#2e2e33] text-white shadow-none transition-all",
                      selectedCategory === ""
                        ? "ring-2 ring-[#4CAF50] text-[#4CAF50] scale-105"
                        : "opacity-85 hover:opacity-100 hover:scale-105",
                    )}
                  >
                    <SupermarketGridIcon className="h-6 w-6" />
                  </span>
                  <span
                    className={cn(
                      "text-[11px] font-semibold",
                      selectedCategory === ""
                        ? "text-[#4CAF50]"
                        : "text-[#d4d4d8]",
                    )}
                  >
                    All ({products.length})
                  </span>
                </button>
                {categories.map((cat, idx) => {
                  const active = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() =>
                        setSelectedCategory(active ? "" : cat.id)
                      }
                      className="flex shrink-0 flex-col items-center gap-1.5 cursor-pointer"
                    >
                      <span
                        className={cn(
                          "flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-[#2e2e33] text-white shadow-none transition-all",
                          active
                            ? "ring-2 ring-[#4CAF50] text-[#4CAF50] scale-105"
                            : "opacity-85 hover:opacity-100 hover:scale-105",
                        )}
                      >
                        {cat.image_available ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={`/api/categories/${cat.id}/image`}
                            alt={cat.name}
                            className="h-11 w-11 rounded-full object-cover"
                          />
                        ) : (
                          <SupermarketCategoryIcon index={idx} className="h-6 w-6" />
                        )}
                      </span>
                      <span
                        className={cn(
                          "max-w-[82px] truncate text-[11px] font-semibold",
                          active ? "text-[#4CAF50]" : "text-[#d4d4d8]",
                        )}
                      >
                        {cat.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Popular Products Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Popular Products
                </h2>
                <p className="text-xs text-muted">
                  <span className="font-semibold text-[#4CAF50]">
                    {filteredProducts.length}+ New
                  </span>{" "}
                  items ready for instant checkout
                </p>
              </div>
              <Link
                href={portalHref(user?.role, "/products")}
                className="group inline-flex items-center gap-2 text-xs font-semibold text-white hover:text-[#4CAF50]"
              >
                <span>View More</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#48484f] text-white group-hover:bg-[#4CAF50]">
                  ›
                </span>
              </Link>
            </div>

            {filteredProducts.length === 0 ? (
              <EmptyState
                title="No products found"
                description="Try clearing your search or category filter."
              />
            ) : viewMode === "table" ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Stock</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredProducts.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>
                        <div className="font-semibold text-white">{p.name}</div>
                        <div className="text-xs text-muted">
                          {p.category?.name ?? "General"}
                          {p.barcode ? ` · ${p.barcode}` : ""}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-semibold text-white tabular-nums">
                        {formatMoney(p.price)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge
                          variant={
                            p.quantity <= 0
                              ? "danger"
                              : p.quantity <= 10
                                ? "warning"
                                : "success"
                          }
                        >
                          {p.quantity}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {isViewOnly ? (
                          <Badge variant="secondary">View-Only</Badge>
                        ) : (
                          <Button
                            size="sm"
                            onClick={() => cart.addToCart(p)}
                            disabled={p.quantity <= 0 || cart.checkingOut}
                          >
                            + Add
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div
                className={cn(
                  "grid grid-cols-2 gap-x-3 gap-y-12 pt-9 min-[460px]:gap-x-4 min-[460px]:gap-y-14 min-[460px]:pt-10 lg:grid-cols-3",
                  hideOrderTicket && "xl:grid-cols-4 2xl:grid-cols-5",
                )}
              >
                {filteredProducts.map((p, idx) => {
                  const rating = (
                    4.5 +
                    ((Number(p.id) || idx) % 5) * 0.1
                  ).toFixed(1);
                  const out = p.quantity <= 0;
                  return (
                    <div
                      key={p.id}
                      onClick={() => {
                        if (!isViewOnly && !out && !cart.checkingOut) {
                          cart.addToCart(p);
                        }
                      }}
                      className={cn(
                        "group relative flex flex-col rounded-xl border border-white/[0.07] bg-[#2a2a2e] px-2.5 pt-12 pb-3 text-center shadow-none transition-all duration-200 min-[460px]:rounded-2xl min-[460px]:px-4 min-[460px]:pt-16 min-[460px]:pb-4",
                        out
                          ? "opacity-55 cursor-not-allowed"
                          : isViewOnly
                            ? "hover:border-[#4CAF50]/45"
                            : "cursor-pointer hover:border-[#4CAF50]/45",
                      )}
                    >
                      {/* Floating Pop-Out Top Product Image */}
                      <div className="absolute -top-8 left-1/2 flex h-20 w-20 -translate-x-1/2 items-center justify-center min-[460px]:-top-10 min-[460px]:h-24 min-[460px]:w-24">
                        {p.image_available ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={`/api/products/${p.id}/image?v=${encodeURIComponent(p.updatedAt ?? "")}`}
                            alt={p.name}
                            className="max-h-20 max-w-20 rounded-2xl object-contain  transition-transform duration-300  min-[460px]:max-h-24 min-[460px]:max-w-24"
                          />
                        ) : (
                          <div className="flex h-16 w-16 flex-col items-center justify-center rounded-full border border-white/10 bg-[#2e2e33] text-white shadow-none min-[460px]:h-20 min-[460px]:w-20">
                            <PhotoPlaceholderIcon className="h-5 w-5 text-[#4CAF50] min-[460px]:h-6 min-[460px]:w-6" />
                            <span className="mt-0.5 text-[9px] font-semibold text-[#d4d4d8]">
                              {p.name.slice(0, 2).toUpperCase()}
                            </span>
                          </div>
                        )}
                      </div>

                      <h3 className="line-clamp-1 font-display text-[13px] font-bold text-white group-hover:text-[#4CAF50] min-[460px]:text-sm">
                        {p.name}
                      </h3>
                      <p className="mt-0.5 hidden text-[10px] font-medium text-[#71717a] min-[460px]:block">
                        Starting From
                      </p>
                      <p className="mt-1 font-display text-sm font-semibold text-white tabular-nums min-[460px]:mt-0.5 min-[460px]:text-base">
                        {formatMoney(p.price)}
                      </p>

                      <div className="mt-2.5 flex items-end justify-between gap-1 border-t border-white/[0.06] pt-2 text-[10px] min-[460px]:mt-3 min-[460px]:gap-0 min-[460px]:pt-2.5 min-[460px]:text-[11px]">
                        <div className="flex items-center gap-1 font-bold text-white">
                          <StarIcon className="h-3.5 w-3.5 text-[#4CAF50]" />
                          <span>{rating}</span>
                        </div>
                        <div className="text-right leading-tight">
                          <span className="block font-mono text-[11px] font-semibold text-[#a1a1aa]">
                            {p.quantity}
                          </span>
                          <span className="text-[10px] font-bold text-white">
                            Total Stock
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
        )}

        {/* RIGHT: Perforated Order Ticket & Cart Panel matching reference */}
        {!hideOrderTicket && (
          <aside className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#3c3c42] p-5 text-white shadow-none xl:sticky xl:top-20">
            {/* Cart Title + Order ID */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CartIcon className="h-4.5 w-4.5 text-[#4CAF50]" />
                <h2 className="font-display text-base font-bold text-white">
                  Cart
                </h2>
                {cart.itemCount > 0 && (
                  <span className="rounded-full bg-[#4CAF50] px-2 py-0.5 text-[10px] font-bold text-white">
                    {cart.itemCount}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-white/75">
                  Order ID: #1099
                </span>
                {cart.cart.length > 0 && (
                  <button
                    type="button"
                    onClick={cart.clearCart}
                    disabled={cart.checkingOut}
                    className="text-[11px] font-semibold text-[#4CAF50] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Compact customer selector (the delivery-address card is not shown in POS) */}
            <div className="mt-3 flex items-center gap-2">
              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/55">
                Customer
              </span>
              <div className="min-w-0 flex-1">
                <Select
                  value={cart.customer.customerId ?? ""}
                  onChange={(e) => handleSelectCustomer(e.target.value)}
                  aria-label="Select customer"
                  className="h-8 bg-[#2e2e33] text-xs"
                >
                  <option value="">Walk-in Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone}) · {c.loyaltyPoints} pts
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {/* Segmented Pill Toggle: Delivery | In-Store | Pickup */}
            <div className="mt-3.5 grid grid-cols-3 rounded-full border border-white/15 bg-[#2e2e33] p-1 text-xs">
              {(
                [
                  ["delivery", "Delivery"],
                  ["dine_in", "In-Store"],
                  ["takeaway", "Pickup"],
                ] as const
              ).map(([key, label]) => {
                const active = fulfillmentMode === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFulfillmentMode(key)}
                    className={cn(
                      "h-8 rounded-full font-semibold transition-all cursor-pointer",
                      active
                        ? "bg-[#4CAF50] text-white shadow-sm"
                        : "text-white/75 hover:text-white",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Cart Items List */}
            <div className="mt-4 max-h-[250px] space-y-3 overflow-y-auto pr-1">
              {cart.cart.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-black/15 p-6 text-center text-xs text-white/75">
                  Tap any product card on the left or scan a barcode to add items
                  to your order ticket.
                </div>
              ) : (
                cart.cart.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-3 border-b border-white/10 pb-3 last:border-b-0"
                  >
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#2e2e33] text-xs font-bold text-white shadow">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/products/${item.productId}/image`}
                        alt={item.productName}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display =
                            "none";
                        }}
                        className="h-full w-full object-cover"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-white">
                        {item.productName}
                      </p>
                      <p className="text-[11px] text-white/70 tabular-nums">
                        {formatMoney(item.price)}
                        {item.unitId && item.quantityMultiplier > 1
                          ? ` · ${item.unitId} × ${cart.formatMultiplier(item.quantityMultiplier)}`
                          : ""}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => cart.adjustQuantity(item.key, -1)}
                          className="flex h-5 w-5 items-center justify-center rounded-full border border-white/40 text-xs leading-none text-white hover:bg-white/15 cursor-pointer"
                          aria-label={`Decrease ${item.productName}`}
                        >
                          −
                        </button>
                        <span className="font-mono text-xs font-bold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => cart.adjustQuantity(item.key, 1)}
                          className="flex h-5 w-5 items-center justify-center rounded-full border border-white/40 text-xs leading-none text-white hover:bg-white/15 cursor-pointer"
                          aria-label={`Increase ${item.productName}`}
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => cart.removeFromCart(item.key)}
                        title={`Remove ${item.productName}`}
                        className="flex h-7 w-11 items-center justify-center rounded-full bg-white text-xs font-bold text-[#18181b] shadow hover:bg-[#4CAF50] hover:text-white cursor-pointer"
                      >
                        <CloseIcon className="h-3.5 w-3.5 text-[#18181b]" />
                      </button>
                      <span className="font-mono text-xs font-bold text-white tabular-nums">
                        {formatMoney(item.price * item.quantity)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Perforated Ticket Notch Cutouts + Dashed Tear Line */}
            <div className="relative my-5 flex items-center">
              <span
                aria-hidden="true"
                className=" -ml-8 h-7 w-7 shrink-0 rounded-full bg-[#1c1c1e]"
              />
              <div className="w-full border-t-2 border-dashed border-[#222226]" />
              <span
                aria-hidden="true"
                className="-mr-8 h-7 w-7 shrink-0 rounded-full bg-[#1c1c1e]"
              />
            </div>

            {/* Promotion / Discount Pill Bar & Payment Method */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 rounded-full bg-[#4c4c54] py-1.5 pr-1.5 pl-4">
                <span className="text-xs font-medium text-white/90">
                  Promotion / Discount
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    step="100"
                    placeholder="0 TSh"
                    value={cart.discountInput}
                    onChange={(e) => cart.setDiscountInput(e.target.value)}
                    className="h-7 w-24 rounded-full bg-[#141416] px-3 text-center font-mono text-xs font-bold text-white focus:outline-none"
                  />
                  <span className="rounded-full bg-[#141416] px-3 py-1.5 text-[11px] font-bold tracking-wider text-white">
                    TRYNEW
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-full bg-[#4c4c54] py-1.5 pr-2 pl-4">
                <span className="text-xs font-medium text-white/90">
                  Payment Method
                </span>
                <select
                  value={cart.paymentMethod}
                  onChange={(e) =>
                    cart.setPaymentMethod(
                      e.target.value as
                        | "cash"
                        | "mobile_money"
                        | "card"
                        | "bank_transfer",
                    )
                  }
                  className="h-7 rounded-full bg-[#141416] px-3 text-xs font-semibold text-white focus:outline-none"
                >
                  <option value="cash">Cash</option>
                  <option value="mobile_money">Mobile Money</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>
            </div>

            {/* Subtotal, Tax & Total */}
            <div className="mt-4 space-y-2 text-xs">
              <div className="flex justify-between text-white/85">
                <span>Sub Total</span>
                <span className="font-semibold tabular-nums">
                  {formatMoney(cart.subtotal)}
                </span>
              </div>
              {cart.discount > 0 && (
                <div className="flex justify-between text-[#4ade80]">
                  <span>Discount</span>
                  <span className="font-semibold tabular-nums">
                    −{formatMoney(cart.discount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-white/85">
                <span>Tax ({cart.taxRatePercent}%)</span>
                <span className="font-semibold tabular-nums">
                  {formatMoney(cart.taxAmount)}
                </span>
              </div>
              <div className="flex justify-between border-t border-white/15 pt-2.5 font-display text-base font-semibold text-white">
                <span>TOTAL</span>
                <span className="tabular-nums">
                  {formatMoney(cart.grandTotal)}
                </span>
              </div>
            </div>

            {cart.checkoutError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-danger/40 bg-danger/20 p-2.5 text-xs text-white"
              >
                {cart.checkoutError}
              </div>
            )}

            {/* Full-Width Dark Pill "Confirm Order" Button matching reference */}
            {isViewOnly ? (
              <div className="mt-5 flex h-12 w-full items-center justify-center rounded-full border border-[#4CAF50]/30 bg-[#141416] font-display text-xs font-bold text-[#4CAF50]">
                View-Only Admin POS Supervision
              </div>
            ) : (
              <button
                type="button"
                disabled={cart.cart.length === 0 || cart.checkingOut}
                onClick={() => void handleCompleteSale()}
                className="mt-5 flex h-12 w-full items-center justify-center rounded-full bg-[#141416] font-display text-sm font-bold text-white shadow-none transition-all hover:bg-black disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
              >
                {cart.checkingOut
                  ? "Processing Order…"
                  : `Confirm Order — ${formatMoney(cart.grandTotal)}`}
              </button>
            )}
          </aside>
        )}
      </div>

      {/* POS LOG SECTION — All Added Products & Live POS Activity Log */}
      <section
        id="pos-added-products-log"
        aria-labelledby="pos-log-heading"
        className="space-y-4 pt-4"
      >
        <Card>
          <CardContent className="space-y-4 p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2
                  id="pos-log-heading"
                  className="font-display text-lg font-bold text-white"
                >
                  {isViewOnly
                    ? `POS Log — ${selectedSupermarket?.name ?? "All supermarkets"}`
                    : `POS Log — All Added Products (${products.length})`}
                </h2>
                <p className="text-xs text-muted">
                  {isViewOnly ? (
                    <>
                      Stock movements performed by the managers and
                      marketmasters of{" "}
                      {selectedSupermarket?.name ?? "all supermarkets"}. The
                      Added Products registry below is store-wide.
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-[#4CAF50]">
                        Complete POS Product Registry &amp; Addition Log ·{" "}
                      </span>
                      Tracks every product added to the POS system, shelf location,
                      stock balance, and live POS cart/scan activity.
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isViewOnly && (
                  <Select
                    value={selectedSupermarketId}
                    onChange={(event) =>
                      setSelectedSupermarketId(event.target.value)
                    }
                    aria-label="Filter POS log by supermarket"
                    className="h-9 w-full sm:w-52"
                  >
                    <option value="all">All supermarkets</option>
                    {supermarkets.map((supermarket) => (
                      <option key={supermarket.id} value={supermarket.id}>
                        {supermarket.name}
                      </option>
                    ))}
                  </Select>
                )}
                <Input
                  placeholder="Search POS log by product, barcode, category…"
                  value={posLogSearch}
                  onChange={(e) => setPosLogSearch(e.target.value)}
                  className="h-9 w-full sm:w-64"
                />
              </div>
            </div>

            {/* POS Log Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", `All Added Products (${products.length})`],
                  ["activity", isViewOnly
                    ? `Supermarket Activity (${adminMovements.length})`
                    : `POS Cart & Scan Log (${cart.posLog.length})`],
                  [
                    "in_stock",
                    `In Stock (${products.filter((p) => p.quantity > 0).length})`,
                  ],
                  [
                    "low_stock",
                    `Low / Out of Stock (${products.filter((p) => p.quantity <= 10).length})`,
                  ],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPosLogFilter(key)}
                  className={cn(
                    "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                    posLogFilter === key
                      ? "bg-[#4CAF50] text-white shadow-sm"
                      : "border border-white/10 bg-[#1c1c1e] text-muted hover:text-white",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {posLogFilter === "activity" && isViewOnly ? (
              adminMovementsLoading ? (
                <SkeletonText lines={4} />
              ) : adminMovementsError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-danger/30 bg-danger/15 px-4 py-3 text-xs text-danger"
                >
                  {adminMovementsError}
                </div>
              ) : visibleAdminMovements.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 bg-[#1c1c1e] p-6 text-center text-xs text-muted">
                  No POS activity recorded
                  {selectedSupermarket
                    ? ` for ${selectedSupermarket.name}`
                    : ""}{" "}
                  yet.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead>Barcode</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Unit Price</TableHead>
                      <TableHead>Performed By</TableHead>
                      <TableHead className="text-right">Date</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleAdminMovements.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="font-semibold text-white">
                          {entry.productName}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted">
                          {entry.barcode ?? "—"}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              entry.movementType === "IN"
                                ? "success"
                                : entry.saleId
                                  ? "default"
                                  : "secondary"
                            }
                          >
                            {entry.movementType === "IN"
                              ? "Received"
                              : entry.saleId
                                ? "POS Sale"
                                : "Issued"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-mono font-bold text-white tabular-nums">
                          {entry.movementType === "IN"
                            ? `+${entry.quantity}`
                            : `-${entry.quantity}`}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-white tabular-nums">
                          {entry.unitPrice !== undefined
                            ? formatMoney(entry.unitPrice)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted">
                          {entry.performedBy ? (
                            <>
                              {entry.performedBy.name}
                              {entry.performedBy.supermarketId
                                ? ` · ${
                                    supermarkets.find(
                                      (s) =>
                                        s.id === entry.performedBy?.supermarketId,
                                    )?.name ?? ""
                                  }`
                                : ""}
                            </>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted">
                          {formatBusinessDateTime(entry.date)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )
            ) : posLogFilter === "activity" ? (
              cart.posLog.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 bg-[#1c1c1e] p-6 text-center text-xs text-muted">
                  No recent POS cart tap or barcode scan events recorded in this
                  session yet. Switch to &ldquo;All Added Products&rdquo; to
                  view all {products.length} products registered in POS.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead>Barcode</TableHead>
                      <TableHead>POS Action</TableHead>
                      <TableHead className="text-right">Qty Added</TableHead>
                      <TableHead className="text-right">Unit Price</TableHead>
                      <TableHead className="text-right">Logged At</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {cart.posLog
                      .filter((entry) => {
                        const q = posLogSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          entry.productName.toLowerCase().includes(q) ||
                          (entry.barcode ?? "").toLowerCase().includes(q)
                        );
                      })
                      .map((entry) => (
                        <TableRow key={entry.id}>
                          <TableCell className="font-semibold text-white">
                            {entry.productName}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-muted">
                            {entry.barcode ?? "—"}
                          </TableCell>
                          <TableCell>
                            <Badge variant="default">
                              {entry.source === "barcode_scan"
                                ? "Barcode Scanned"
                                : entry.source === "checkout"
                                  ? "POS Sale Completed"
                                  : entry.source === "product_deleted"
                                    ? "Product Deleted"
                                    : "Added to POS Cart"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right font-mono font-bold text-white tabular-nums">
                            {entry.source === "product_deleted"
                              ? `-${entry.quantity}`
                              : `+${entry.quantity}`}
                          </TableCell>
                          <TableCell className="text-right font-semibold text-white tabular-nums">
                            {formatMoney(entry.price)}
                          </TableCell>
                          <TableCell className="text-right text-xs text-muted">
                            {formatBusinessDateTime(entry.timestamp)}
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              )
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Added Product</TableHead>
                    <TableHead>Category &amp; Barcode</TableHead>
                    <TableHead>Shelf Placement</TableHead>
                    <TableHead className="text-right">POS Price</TableHead>
                    <TableHead className="text-right">Stock Qty</TableHead>
                    <TableHead className="text-right">POS Status</TableHead>
                    <TableHead className="text-right">Added / Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {products
                    .filter((p) => {
                      if (posLogFilter === "in_stock" && p.quantity <= 0) {
                        return false;
                      }
                      if (posLogFilter === "low_stock" && p.quantity > 10) {
                        return false;
                      }
                      const q = posLogSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        p.name.toLowerCase().includes(q) ||
                        (p.barcode ?? "").toLowerCase().includes(q) ||
                        (p.category?.name ?? "").toLowerCase().includes(q) ||
                        (p.supplier?.companyName ?? "").toLowerCase().includes(q)
                      );
                    })
                    .map((p) => {
                      const placement = p.shelfPlacements?.[0] ?? null;
                      return (
                        <TableRow key={p.id}>
                          <TableCell>
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#1c1c1e] text-xs font-bold text-[#4CAF50]">
                                {p.image_available ? (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={`/api/products/${p.id}/image?v=${encodeURIComponent(p.updatedAt ?? "")}`}
                                    alt={p.name}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <span>{p.name.slice(0, 2).toUpperCase()}</span>
                                )}
                              </div>
                              <div>
                                <Link
                                  href={portalHref(
                                    user?.role,
                                    `/products/${p.id}`,
                                  )}
                                  className="font-semibold text-white hover:text-[#4CAF50] hover:underline"
                                >
                                  {p.name}
                                </Link>
                                <p className="text-[11px] text-muted">
                                  {p.supplier?.companyName ?? "Direct Store Stock"}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className="block text-xs font-medium text-white">
                              {p.category?.name ?? "General"}
                            </span>
                            <span className="font-mono text-[11px] text-muted">
                              {p.barcode}
                            </span>
                          </TableCell>
                          <TableCell className="text-xs text-muted">
                            {placement ? (
                              <span className="text-white">
                                <strong className="text-[#4CAF50]">
                                  {placement.departmentCode}
                                </strong>{" "}
                                · {placement.shelfCode} · Col{" "}
                                {placement.columnNumber}
                              </span>
                            ) : (
                              "Unassigned"
                            )}
                          </TableCell>
                          <TableCell className="text-right font-semibold text-white tabular-nums">
                            {formatMoney(p.price)}
                          </TableCell>
                          <TableCell className="text-right font-mono font-bold text-white tabular-nums">
                            {p.quantity}
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge
                              variant={
                                p.quantity <= 0
                                  ? "danger"
                                  : p.quantity <= 10
                                    ? "warning"
                                    : "success"
                              }
                            >
                              {p.quantity <= 0
                                ? "Out of Stock"
                                : p.quantity <= 10
                                  ? "Low Stock"
                                  : "Active in POS"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right text-xs text-muted">
                            {p.updatedAt
                              ? formatBusinessDateTime(p.updatedAt)
                              : p.createdAt
                                ? formatBusinessDateTime(p.createdAt)
                                : "Logged"}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

function SupermarketGridIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}

function SupermarketCategoryIcon({ index, className }: { index: number; className?: string }) {
  const variant = index % 6;
  if (variant === 0) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </svg>
    );
  }
  if (variant === 1) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
        <line x1="7" y1="7" x2="7.01" y2="7" />
      </svg>
    );
  }
  if (variant === 2) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
        <path d="M3 6h18" />
        <path d="M16 10a4 4 0 0 1-8 0" />
      </svg>
    );
  }
  if (variant === 3) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 4v16M20 4v16M4 8h16M4 14h16M4 20h16" />
      </svg>
    );
  }
  if (variant === 4) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="9" cy="21" r="1" />
        <circle cx="20" cy="21" r="1" />
        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2 3 7v10l9 5 9-5V7l-9-5Z" />
      <path d="M3 7l9 5 9-5" />
      <path d="M12 22V12" />
    </svg>
  );
}

function PhotoPlaceholderIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </svg>
  );
}

function CartIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="21" r="1" />
      <circle cx="20" cy="21" r="1" />
      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
    </svg>
  );
}
