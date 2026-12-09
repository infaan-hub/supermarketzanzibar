// Products catalogue page (`/products`, `/market/products`, `/admin/products`).
//
// Live search, category & low-stock filtering, inline product registration with
// photo upload, card-level photo preview & quick upload, and drill-down
// into product detail.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ArrowRightIcon, StarIcon } from "@/components/ui/icons";
import { useAuth } from "@/components/auth/auth-provider";
import { useToast } from "@/components/ui/toast";
import { useProducts } from "@/hooks/useProducts";
import { SupermarketScopeSelect } from "@/components/admin/supermarket-scope-select";
import { SupermarketSummary } from "@/components/admin/supermarket-summary";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { useCategories } from "@/hooks/useCategories";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import {
  createProduct,
  fetchSupermarketsSummary,
  uploadProductImage,
} from "@/lib/api";
import { isAdminRole, isManagerOnlyRole, isMarketMasterRole, isProductRole, portalHref } from "@/lib/auth/roles";
import { formatCount, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Product, SupermarketSummaryRow } from "@/types/api";

const PAGE_SIZE = 24;

export default function ProductsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const canManageProducts = isProductRole(user?.role);
  const isAdmin = isAdminRole(user?.role);
  const { supermarketId: scopeSupermarketId } = useSupermarketScope();
  const scopedSupermarketId =
    isAdmin && scopeSupermarketId !== "all"
      ? scopeSupermarketId
      : (isMarketMasterRole(user?.role) || isManagerOnlyRole(user?.role))
        ? (user?.supermarket_id ?? undefined)
        : undefined;
  const { settings } = useStoreSettings();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [stockFilter, setStockFilter] = useState<"all" | "low" | "out">("all");
  const [sort, setSort] = useState<"name" | "newest" | "updated">("name");
  const [page, setPage] = useState(1);

  // Register Product state
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newCostPrice, setNewCostPrice] = useState("");
  const [newQuantity, setNewQuantity] = useState("0");
  const [newCategoryId, setNewCategoryId] = useState("");
  const [newSupermarketId, setNewSupermarketId] = useState("");
  const [supermarkets, setSupermarkets] = useState<SupermarketSummaryRow[]>([]);
  const [newDescription, setNewDescription] = useState("");
  const [newImageFile, setNewImageFile] = useState<File | null>(null);
  const [newImagePreview, setNewImagePreview] = useState<string | null>(null);

  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [uploadingCardId, setUploadingCardId] = useState<string | null>(null);
  const [imageBustByProductId, setImageBustByProductId] = useState<
    Record<string, string>
  >({});

  const {
    data: categoriesData,
    loading: catsLoading,
    error: catsError,
  } = useCategories(undefined, scopedSupermarketId);
  // Categories for the create form follow the product's owning supermarket
  // (admins pick it in the form; store staff always use their own store), so
  // a category added for that store is selectable here — and categories of
  // other supermarkets (which the server would reject) never appear.
  const formSupermarketId = isAdmin
    ? newSupermarketId || scopedSupermarketId || undefined
    : scopedSupermarketId;
  const { data: formCategoriesData } = useCategories(
    undefined,
    formSupermarketId,
  );
  const { data, loading, error, refresh } = useProducts({
    search: debouncedSearch.trim() || undefined,
    categoryId: categoryId || undefined,
    supermarketId: scopedSupermarketId,
    stock: stockFilter === "all" ? undefined : stockFilter,
    maxQuantity:
      stockFilter === "low" ? settings.lowStockThreshold : undefined,
    sort,
    page,
    take: PAGE_SIZE,
  });

  // Server-side search: wait for typing to settle before fetching.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Admins must choose the owning supermarket for a new product (each
  // product belongs to exactly one supermarket). Default to the current
  // admin scope when it is narrowed to a single store.
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetchSupermarketsSummary()
      .then((res) => {
        if (!cancelled) setSupermarkets(res.supermarkets ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin && scopedSupermarketId) {
      setNewSupermarketId((current) => current || scopedSupermarketId);
    }
  }, [isAdmin, scopedSupermarketId]);

  useEffect(() => {
    return () => {
      if (newImagePreview) URL.revokeObjectURL(newImagePreview);
    };
  }, [newImagePreview]);

  const categories = useMemo(
    () => categoriesData?.categories ?? [],
    [categoriesData],
  );
  const formCategories = useMemo(
    () =>
      (formCategoriesData?.categories ?? []).filter(
        (c) =>
          !c.supermarketId ||
          !formSupermarketId ||
          c.supermarketId === formSupermarketId,
      ),
    [formCategoriesData, formSupermarketId],
  );

  // If the owning supermarket changes, drop a category selection that does
  // not belong to the new store.
  useEffect(() => {
    if (
      newCategoryId &&
      formCategoriesData &&
      !formCategories.some((c) => c.id === newCategoryId)
    ) {
      setNewCategoryId("");
    }
  }, [formCategories, formCategoriesData, newCategoryId]);
  const allProducts = useMemo(() => data?.products ?? [], [data]);

  const handleSelectNewImage = (file: File | null) => {
    if (newImagePreview) URL.revokeObjectURL(newImagePreview);
    if (!file) {
      setNewImageFile(null);
      setNewImagePreview(null);
      return;
    }
    setNewImageFile(file);
    setNewImagePreview(URL.createObjectURL(file));
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageProducts || creating) return;
    const createSupermarketId = isAdmin
      ? newSupermarketId || scopedSupermarketId
      : scopedSupermarketId;
    if (isAdmin && !createSupermarketId) {
      setCreateError("Select the supermarket that owns this product.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await createProduct({
        name: newName.trim(),
        price: newPrice.trim(),
        costPrice: newCostPrice.trim() || undefined,
        quantity: Math.max(0, Number.parseInt(newQuantity || "0", 10) || 0),
        categoryId: newCategoryId || null,
        supermarketId: createSupermarketId ?? undefined,
        description: newDescription.trim() || undefined,
      });

      let imageUploaded = false;
      if (newImageFile) {
        try {
          const imgRes = await uploadProductImage(created.id, newImageFile);
          imageUploaded = imgRes.image_available;
          setImageBustByProductId((prev) => ({
            ...prev,
            [created.id]: imgRes.updatedAt || String(Date.now()),
          }));
        } catch (imgErr) {
          setCreateError(
            `Product "${created.name}" was created, but image upload failed: ${
              imgErr instanceof Error ? imgErr.message : "upload error"
            }`,
          );
        }
      }

      setNewName("");
      setNewPrice("");
      setNewCostPrice("");
      setNewQuantity("0");
      setNewCategoryId("");
      setNewSupermarketId("");
      setNewDescription("");
      handleSelectNewImage(null);
      setShowCreate(false);
      // Clear filters and show newest first so the just-created product is
      // always visible even when the store has many products.
      setSearch("");
      setDebouncedSearch("");
      setCategoryId("");
      setStockFilter("all");
      setSort("newest");
      setPage(1);
      toast.success(
        `Product "${created.name}" registered${imageUploaded ? " with photo" : ""} (Barcode: ${created.barcode ?? "assigned"}).`,
      );
      refresh();
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Unable to register product.",
      );
    } finally {
      setCreating(false);
    }
  };

  const handleCardImageUpload = async (product: Product, file: File) => {
    if (!canManageProducts) return;
    setUploadingCardId(product.id);
    setCreateError(null);
    try {
      const res = await uploadProductImage(product.id, file);
      setImageBustByProductId((prev) => ({
        ...prev,
        [product.id]: res.updatedAt || String(Date.now()),
      }));
      toast.success(`Photo updated for "${product.name}".`);
      refresh();
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Unable to upload product photo.",
      );
    } finally {
      setUploadingCardId(null);
    }
  };

  const visibleProducts = allProducts;
  const pagination = data?.pagination;
  const totalProducts = pagination?.total ?? 0;
  const firstVisible =
    pagination && visibleProducts.length > 0
      ? (pagination.page - 1) * pagination.take + 1
      : 0;
  const lastVisible =
    visibleProducts.length > 0
      ? firstVisible + visibleProducts.length - 1
      : 0;
  const hasFilters = Boolean(
    debouncedSearch.trim() || categoryId || stockFilter !== "all",
  );
  const storeStaffUnassigned =
    (isManagerOnlyRole(user?.role) || isMarketMasterRole(user?.role)) &&
    !user?.supermarket_id;

  // Any change to the query resets to the first page.
  useEffect(() => {
    setPage(1);
  }, [
    debouncedSearch,
    categoryId,
    stockFilter,
    sort,
    scopedSupermarketId,
    settings.lowStockThreshold,
  ]);

  if ((loading || catsLoading) && !data) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-6">
        <SkeletonText lines={2} className="w-[40%]" />
        <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <Card key={i} className="h-72">
              <Skeleton className="h-full w-full" />
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (error || catsError) {
    return (
      <div className="mx-auto max-w-[1400px] space-y-6">
        <h1 className="font-display text-2xl font-bold text-foreground">
          Products
        </h1>
        <EmptyState
          title="Unable to load products"
          description={(error || catsError)?.message}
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
    <div className="mx-auto max-w-[1400px] space-y-6">
      <SupermarketScopeSelect />
      <SupermarketBrand />
      <SupermarketSummary />

      <PageHeader
        title="Products"
        description={
          totalProducts === 0
            ? "No active products."
            : `Showing ${formatCount(firstVisible)}–${formatCount(lastVisible)} of ${formatCount(totalProducts)} active products.`
        }
        actions={
          canManageProducts ? (
            <>
              <Link href={portalHref(user?.role, "/barcodes")}>
                <Button size="sm" variant="secondary">
                  Print Labels
                </Button>
              </Link>
              <Button
                size="sm"
                variant={showCreate ? "secondary" : "default"}
                onClick={() => {
                  setCreateError(null);
                  setShowCreate((v) => !v);
                }}
              >
                {showCreate ? "Cancel" : "+ Register Product"}
              </Button>
            </>
          ) : undefined
        }
      />

      {createError && (
        <div className="rounded-lg border border-danger/25 bg-danger/10 px-4 py-2.5 text-sm text-danger">
          {createError}
        </div>
      )}

      {showCreate && canManageProducts && (
        <Card>
          <CardHeader>
            <CardTitle>Register New Product</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateProduct} className="space-y-4">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Left: Product Fields & Image Picker */}
                <div className="space-y-4 lg:col-span-12">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      placeholder="Product name *"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      required
                    />
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Selling price (TSh) *"
                      value={newPrice}
                      onChange={(e) => setNewPrice(e.target.value)}
                      required
                    />
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Cost price (TSh)"
                      value={newCostPrice}
                      onChange={(e) => setNewCostPrice(e.target.value)}
                    />
                    <Input
                      type="number"
                      min="0"
                      step="1"
                      placeholder="Opening stock qty"
                      value={newQuantity}
                      onChange={(e) => setNewQuantity(e.target.value)}
                    />
                    <Select
                      value={newCategoryId}
                      onChange={(e) => setNewCategoryId(e.target.value)}
                      aria-label="Product category"
                    >
                      <option value="">Uncategorized</option>
                      {formCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                    {isAdmin && (
                      <Select
                        value={newSupermarketId}
                        onChange={(e) => setNewSupermarketId(e.target.value)}
                        aria-label="Owning supermarket"
                        required
                      >
                        <option value="">Owning supermarket *</option>
                        {supermarkets.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    )}
                    <Input
                      placeholder="Short description (optional)"
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                    />
                  </div>

                  {/* Product Image Picker */}
                  <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface-subtle p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-white">
                        {newImagePreview ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={newImagePreview}
                            alt="New product preview"
                            className="h-full w-full object-contain p-1"
                          />
                        ) : (
                          <PhotoPlaceholderIcon className="h-6 w-6 text-muted-foreground" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground">
                          Product Image
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted">
                          {newImageFile
                            ? `${newImageFile.name} (${Math.round(newImageFile.size / 1024)} KB) — ready to upload`
                            : "JPG, PNG, WebP, or GIF up to 5 MB."}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-border bg-white px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-muted">
                        {newImageFile ? "Change Image" : "Add Product Image"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          className="sr-only"
                          onChange={(e) =>
                            handleSelectNewImage(e.target.files?.[0] ?? null)
                          }
                        />
                      </label>
                      {newImageFile && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleSelectNewImage(null)}
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

              </div>

              <div className="flex justify-end">
                <Button type="submit" isLoading={creating}>
                  {newImageFile
                    ? "Upload Photo & Save Product"
                    : "Save Product"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Search and filters in one bar: on phones the selects sit inside
          the bar under the search field; on desktop they join the row. */}
      <div className="rounded-[26px] border border-white/10 bg-[#141416] p-2 sm:rounded-full sm:p-1.5 lg:flex lg:items-center lg:gap-2">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Input
            placeholder="Search Marketplace products, categories, or barcode…"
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
        <div className="mt-2 grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-2 lg:contents lg:mt-0 lg:border-0 lg:pt-0">
          <div className="min-w-0 lg:w-56 lg:shrink-0">
            <label
              htmlFor="product-category-filter"
              className="sr-only"
            >
              Category
            </label>
            <Select
              id="product-category-filter"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="h-10 w-full pl-2.5 pr-7 text-xs sm:h-11 sm:pl-4 sm:pr-9 sm:text-sm"
              aria-label="Filter by category"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.productCount})
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-0 lg:w-44 lg:shrink-0">
            <label
              htmlFor="product-stock-filter"
              className="sr-only"
            >
              Stock level
            </label>
            <Select
              id="product-stock-filter"
              value={stockFilter}
              onChange={(e) =>
                setStockFilter(e.target.value as "all" | "low" | "out")
              }
              className="h-10 w-full pl-2.5 pr-7 text-xs sm:h-11 sm:pl-4 sm:pr-9 sm:text-sm"
              aria-label="Filter by stock level"
            >
              <option value="all">All Stock Levels</option>
              <option value="low">
                Low Stock (≤ {settings.lowStockThreshold})
              </option>
              <option value="out">Out of Stock (0)</option>
            </Select>
          </div>
          <div className="min-w-0 lg:w-44 lg:shrink-0">
            <label
              htmlFor="product-sort"
              className="sr-only"
            >
              Sort
            </label>
            <Select
              id="product-sort"
              value={sort}
              onChange={(e) =>
                setSort(e.target.value as "name" | "newest" | "updated")
              }
              className="h-10 w-full pl-2.5 pr-7 text-xs sm:h-11 sm:pl-4 sm:pr-9 sm:text-sm"
              aria-label="Sort products"
            >
              <option value="name">Name A–Z</option>
              <option value="newest">Newest first</option>
              <option value="updated">Recently updated</option>
            </Select>
          </div>
        </div>
      </div>


      {/* Popular Products Section Header */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div>
          <h2 className="font-display text-lg font-bold text-white">
            Popular Products
          </h2>
          <p className="text-xs text-muted">
            <span className="font-semibold text-[#4CAF50]">
              {formatCount(totalProducts)}
            </span>{" "}
            products stocked across Marketplace shelves
          </p>
        </div>
      </div>

      {visibleProducts.length === 0 ? (
        <EmptyState
          title={hasFilters ? "No products match" : "No products yet"}
          description={
            storeStaffUnassigned
              ? "Your account is not assigned to a supermarket yet. Ask an administrator to assign one."
              : hasFilters
                ? "Try adjusting your search, category, or stock filter."
                : canManageProducts
                  ? "Register the first product for this supermarket."
                  : "No products have been registered for this supermarket yet."
          }
          action={
            canManageProducts && !storeStaffUnassigned ? (
              <Button size="sm" onClick={() => setShowCreate(true)}>
                Register Product
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-x-3 gap-y-12 pt-10 sm:gap-x-5 sm:gap-y-14 lg:grid-cols-3 xl:grid-cols-4">
          {visibleProducts.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              detailHref={portalHref(user?.role, `/products/${p.id}`)}
              lowThreshold={settings.lowStockThreshold}
              reorderLevel={settings.reorderLevel}
              canManage={canManageProducts}
              uploading={uploadingCardId === p.id}
              imageVersion={imageBustByProductId[p.id] ?? p.updatedAt ?? ""}
              onUploadImage={(file) => void handleCardImageUpload(p, file)}
            />
          ))}
        </div>
      )}

      {pagination && pagination.pages > 1 && (
        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <p className="text-xs text-muted">
            Page {pagination.page} of {pagination.pages} ·{" "}
            {formatCount(pagination.total)} products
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

function ProductCard({
  product,
  detailHref,
  lowThreshold,
  reorderLevel,
  canManage,
  uploading,
  imageVersion,
  onUploadImage,
}: {
  product: Product;
  detailHref: string;
  lowThreshold: number;
  reorderLevel: number;
  canManage: boolean;
  uploading: boolean;
  imageVersion: string;
  onUploadImage: (file: File) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageVersion, product.image_available]);

  const isOut = product.quantity <= 0;
  const isLow = product.quantity <= lowThreshold;
  const isRunningLow = product.quantity <= reorderLevel;
  const showImage = product.image_available && !imgFailed;
  // Deterministic 4.5 - 4.9 star rating matching the reference product card footer
  const rating = (4.5 + ((Number(product.id) || 3) % 5) * 0.1).toFixed(1);

  return (
    <div className="group relative flex flex-col rounded-[22px] border border-white/[0.07] bg-[#2a2a2e] px-3 pt-3 pb-3 text-center shadow-[0_18px_38px_-12px_rgba(0,0,0,0.65)] transition-all duration-200 hover:-translate-y-1 hover:border-white/15 sm:rounded-[28px] sm:px-5 sm:pt-20 sm:pb-4">
      {/* Floating Pop-Out Top Product Image matching reference design */}
      <Link
        href={detailHref}
        className="relative mx-auto mb-2.5 flex h-20 w-20 items-center justify-center sm:absolute sm:-top-11 sm:left-1/2 sm:mb-0 sm:h-28 sm:w-28 sm:-translate-x-1/2"
      >
        {showImage ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={`/api/products/${product.id}/image?v=${encodeURIComponent(imageVersion)}`}
            alt={product.name}
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
            className="max-h-20 max-w-20 rounded-2xl object-contain drop-shadow-[0_14px_18px_rgba(0,0,0,0.68)] transition-transform duration-300 group-hover:scale-110 sm:max-h-28 sm:max-w-28"
          />
        ) : (
          <div className="flex h-16 w-16 flex-col items-center justify-center rounded-full border border-white/10 bg-gradient-to-br from-[#38383f] via-[#2e2e34] to-[#222226] text-white shadow-[0_14px_24px_rgba(0,0,0,0.6)] transition-transform duration-300 group-hover:scale-105 sm:h-24 sm:w-24">
            <PhotoPlaceholderIcon className="h-5 w-5 text-[#4CAF50] sm:h-7 sm:w-7" />
            <span className="mt-0.5 text-[9px] font-semibold text-[#d4d4d8]">
              {product.name.slice(0, 2).toUpperCase()}
            </span>
          </div>
        )}
      </Link>

      {/* Top Left Category Pill & Top Right Quick Photo Upload */}
      <div className="relative mb-2.5 flex items-center justify-between gap-1 sm:absolute sm:top-3 sm:right-3 sm:left-3 sm:mb-0">
        <span className="max-w-[110px] truncate rounded-full bg-white/[0.06] px-2 py-0.5 text-[9px] font-medium text-[#d4d4d8] sm:px-2.5 sm:text-[10px]">
          {product.category?.name ?? "General"}
        </span>

        {canManage && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) onUploadImage(f);
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-full bg-[#38383f] px-2 py-0.5 text-[9px] font-semibold text-white transition-colors hover:bg-[#4CAF50] disabled:opacity-60 cursor-pointer sm:px-2.5 sm:text-[10px]"
            >
              {uploading ? "…" : showImage ? "Photo" : "+ Photo"}
            </button>
          </>
        )}
      </div>

      {/* Centered Product Title, "Starting From" & Bold White Price */}
      <Link href={detailHref} className="block">
        <h3 className="line-clamp-1 font-display text-sm font-bold text-white transition-colors group-hover:text-[#4CAF50] sm:text-base">
          {product.name}
        </h3>
      </Link>

      <p className="mt-1 text-[11px] font-medium text-[#71717a]">
        Starting From
      </p>

      <p className="mt-0.5 font-display text-base font-extrabold text-white tabular-nums sm:text-lg">
        {formatMoney(product.price)}
      </p>

      <div className="mt-2.5 space-y-1.5 text-left">
        {product.barcode && (
          <div className="flex items-center justify-between gap-2 rounded-full bg-[#1c1c1e] px-2 py-1 sm:px-3">
            <span className="truncate font-mono text-[9px] text-[#a1a1aa] sm:text-[10px]">
              {product.barcode}
            </span>
            <a
              href={`/api/barcodes/label?value=${encodeURIComponent(product.barcode)}`}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 text-[9px] font-semibold text-[#4CAF50] hover:underline sm:text-[10px]"
              title="Print Code 128 label"
            >
              Label
            </a>
          </div>
        )}
      </div>

      {/* Bottom Footer Row matching reference: Star Rating on left, Total Sale/Stock on right */}
      <div className="mt-auto flex items-end justify-between gap-1 border-t border-white/[0.06] pt-3 text-xs">
        <div className="flex flex-col items-start gap-0.5">
          <div className="flex items-center gap-1 font-bold text-white">
            <StarIcon className="h-3.5 w-3.5 text-[#4CAF50]" />
            <span>{rating}</span>
          </div>
          <Link
            href={detailHref}
            className="text-[10px] font-semibold text-[#4CAF50] hover:underline sm:text-[11px]"
          >
            Manage <ArrowRightIcon className="h-3 w-3" />
          </Link>
        </div>

        <div className="text-right leading-tight">
          <span
            className={cn(
              "block font-mono text-[11px] font-bold tabular-nums sm:text-xs",
              isOut || isLow
                ? "text-[#e53935]"
                : isRunningLow
                  ? "text-[#4CAF50]"
                  : "text-[#a1a1aa]",
            )}
          >
            {product.quantity}
          </span>
          <span className="text-[10px] font-bold text-white sm:text-[11px]">Total Stock</span>
        </div>
      </div>
    </div>
  );
}

function PhotoPlaceholderIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </svg>
  );
}
