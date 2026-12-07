// Admin per-supermarket products (`/admin/management/:id/product`).
//
// Lists only this supermarket's products, registers new products under
// this supermarket with opening stock, and adds stock to existing
// products. Every write is assigned to this supermarket server-side too.

"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  addProductStock,
  createProduct,
  fetchCategories,
  fetchProducts,
  fetchSupermarket,
  uploadProductImage,
} from "@/lib/api";
import { formatCount, formatMoney } from "@/lib/format";
import type { Category, Pagination, Product, Supermarket } from "@/types/api";
import { ManagementStoreHeader } from "../../management-header";

const PAGE_SIZE = 50;

export default function AdminManagementProductsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [supermarket, setSupermarket] = useState<Supermarket | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  // Local list state: a failed refetch keeps the last good products on
  // screen instead of replacing the table with an error.
  const [products, setProducts] = useState<Product[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadProducts = useCallback(
    async (searchValue: string, pageValue: number) => {
      setLoading(true);
      try {
        const response = await fetchProducts({
          supermarketId: id,
          search: searchValue.trim() || undefined,
          // Newest first: a freshly registered product is always at the top
          // of the first page, never past an alphabetical 200-row cutoff.
          sort: "newest",
          page: pageValue,
          take: PAGE_SIZE,
        });
        setProducts(response.products ?? []);
        setPagination(response.pagination ?? null);
        setLoadError(null);
      } catch (err) {
        setLoadError(
          err instanceof Error ? err.message : "Unable to load products.",
        );
      } finally {
        setLoading(false);
      }
    },
    [id],
  );

  // Debounce typing so we do not fire a request per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    void loadProducts(debouncedSearch, page);
  }, [loadProducts, debouncedSearch, page]);

  // Add-product form state
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [costPrice, setCostPrice] = useState("");
  const [quantity, setQuantity] = useState("0");
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Per-row add-stock state
  const [stockQtyByProduct, setStockQtyByProduct] = useState<
    Record<string, string>
  >({});
  const [stockBusyId, setStockBusyId] = useState<string | null>(null);

  // Per-row photo upload state
  const rowPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoTargetId, setPhotoTargetId] = useState<string | null>(null);
  const [photoBusyId, setPhotoBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [detail, cats] = await Promise.all([
          fetchSupermarket(id),
          fetchCategories({ take: 100 }),
        ]);
        if (cancelled) return;
        setSupermarket(detail.supermarket);
        // This store's own categories plus platform categories.
        setCategories(
          (cats.categories ?? []).filter(
            (c) => !c.supermarketId || c.supermarketId === id,
          ),
        );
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

  function handleSelectCreateImage(file: File | null) {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(file);
    setImagePreview(file ? URL.createObjectURL(file) : null);
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setFormError(null);
    setNotice(null);
    try {
      const created = await createProduct({
        name: name.trim(),
        price: price.trim(),
        costPrice: costPrice.trim() || undefined,
        quantity: Math.max(0, Number.parseInt(quantity || "0", 10) || 0),
        categoryId: categoryId || null,
        supermarketId: id,
        description: description.trim() || undefined,
      });

      let photoNote = "";
      if (imageFile) {
        try {
          await uploadProductImage(created.id, imageFile);
          photoNote = " with photo";
        } catch (imgErr) {
          photoNote = `, but image upload failed: ${
            imgErr instanceof Error ? imgErr.message : "upload error"
          }`;
        }
      }

      setName("");
      setPrice("");
      setCostPrice("");
      setQuantity("0");
      setCategoryId("");
      setDescription("");
      handleSelectCreateImage(null);
      // Show the new product immediately (clearing any active search
      // filter), then reconcile with the server's newest-first list.
      setSearch("");
      setDebouncedSearch("");
      setPage(1);
      setProducts((prev) => [
        created,
        ...prev.filter((p) => p.id !== created.id),
      ]);
      setNotice(
        `Product "${created.name}" added to ${supermarket?.name ?? "this supermarket"}${photoNote} (barcode ${created.barcode ?? "assigned"}).`,
      );
      void loadProducts("", 1);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to add this product.",
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleAddStock(productId: string) {
    if (stockBusyId) return;
    const qty = Number.parseInt(stockQtyByProduct[productId] ?? "", 10);
    if (!Number.isInteger(qty) || qty <= 0) {
      setFormError("Enter a positive whole number of units to add.");
      return;
    }
    setStockBusyId(productId);
    setFormError(null);
    setNotice(null);
    try {
      const result = await addProductStock(productId, { quantity: qty });
      setStockQtyByProduct((current) => ({ ...current, [productId]: "" }));
      setNotice(
        `Added ${formatCount(result.quantity)} unit(s); ${formatCount(result.barcodesGenerated)} barcode label(s) generated.`,
      );
      void loadProducts(debouncedSearch, page);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to add stock.",
      );
    } finally {
      setStockBusyId(null);
    }
  }

  async function handleRowPhoto(file: File | null) {
    const productId = photoTargetId;
    setPhotoTargetId(null);
    if (!file || !productId || photoBusyId) return;
    setPhotoBusyId(productId);
    setFormError(null);
    setNotice(null);
    try {
      await uploadProductImage(productId, file);
      setProducts((prev) =>
        prev.map((p) =>
          p.id === productId
            ? { ...p, image_available: true, updatedAt: new Date().toISOString() }
            : p,
        ),
      );
      setNotice("Product photo updated.");
      void loadProducts(debouncedSearch, page);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to upload photo.",
      );
    } finally {
      setPhotoBusyId(null);
    }
  }

  if (storeError) {
    return (
      <div className="mx-auto w-full max-w-[1200px] space-y-6">
        <EmptyState
          title="Supermarket not found"
          description={storeError ?? "This supermarket does not exist."}
          action={
            <Link href="/admin/management">
              <Button>Back to all supermarkets</Button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
      {supermarket ? (
        <ManagementStoreHeader supermarket={supermarket} section="products" />
      ) : (
        <SkeletonText lines={3} />
      )}

      {notice && (
        <p
          role="status"
          className="rounded-md border border-success/20 bg-success/10 p-2.5 text-sm text-success"
        >
          {notice}
        </p>
      )}
      {formError && (
        <p role="alert" className="text-sm text-danger">
          {formError}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Add product</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Input
                placeholder="Product name *"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                aria-label="Product name"
              />
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder="Selling price (TZS) *"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                required
                aria-label="Selling price"
              />
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder="Cost price (TZS)"
                value={costPrice}
                onChange={(event) => setCostPrice(event.target.value)}
                aria-label="Cost price"
              />
              <Input
                type="number"
                min="0"
                step="1"
                placeholder="Opening stock qty"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                aria-label="Opening stock quantity"
              />
              <Select
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
                aria-label="Category"
              >
                <option value="">Uncategorized</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
              <Input
                placeholder="Short description (optional)"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                aria-label="Description"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-white">
                {imagePreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={imagePreview}
                    alt="New product preview"
                    className="h-full w-full object-contain p-1"
                  />
                ) : (
                  <span className="text-[10px] font-semibold text-muted">
                    No image
                  </span>
                )}
              </div>
              <div>
                <label
                  htmlFor="mgmt-product-image"
                  className="cursor-pointer text-sm font-medium text-primary hover:underline"
                >
                  {imageFile ? "Change product image" : "Add product image"}
                </label>
                <p className="mt-0.5 text-[11px] text-muted">
                  {imageFile
                    ? `${imageFile.name} (${Math.round(imageFile.size / 1024)} KB)`
                    : "JPG, PNG, WebP, or GIF up to 5 MB — uploaded right after the product is created."}
                </p>
                <Input
                  id="mgmt-product-image"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="mt-2 max-w-xs"
                  onChange={(event) =>
                    handleSelectCreateImage(event.target.files?.[0] ?? null)
                  }
                />
              </div>
            </div>
            <Button type="submit" isLoading={creating}>
              Add product to {supermarket?.name ?? "this supermarket"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <Input
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Search this supermarket's products…"
          aria-label="Search products"
          className="max-w-md"
        />

        {loadError && products.length > 0 && (
          <p role="alert" className="text-sm text-danger">
            {loadError}{" "}
            <button
              type="button"
              className="font-medium underline"
              onClick={() => void loadProducts(debouncedSearch, page)}
            >
              Retry
            </button>
          </p>
        )}

        {loading && products.length === 0 ? (
          <SkeletonText lines={5} />
        ) : loadError && products.length === 0 ? (
          <Card>
            <CardContent className="space-y-3 p-6 text-center">
              <p className="text-sm text-danger">{loadError}</p>
              <Button
                variant="secondary"
                onClick={() => void loadProducts(debouncedSearch, page)}
              >
                Try again
              </Button>
            </CardContent>
          </Card>
        ) : products.length === 0 ? (
          <EmptyState
            title={
              debouncedSearch.trim() ? "No products match" : "No products yet"
            }
            description={
              debouncedSearch.trim()
                ? "Try a different product name or barcode."
                : "Add the first product above — it will belong only to this supermarket."
            }
          />
        ) : (
          <Card>
            <CardContent className="p-0">
              <input
                ref={rowPhotoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="sr-only"
                aria-label="Upload product photo"
                onChange={(event) => {
                  void handleRowPhoto(event.target.files?.[0] ?? null);
                  event.target.value = "";
                }}
              />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Stock</TableHead>
                    <TableHead className="text-right">Add stock</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {products.map((product) => (
                    <TableRow key={product.id}>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          {product.image_available ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={`/api/products/${product.id}/image?v=${encodeURIComponent(String(product.updatedAt ?? ""))}`}
                              alt=""
                              className="h-9 w-9 shrink-0 rounded-md object-cover"
                            />
                          ) : (
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface-subtle text-[9px] font-semibold text-muted">
                              {product.name.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                          <div>
                            <Link
                              href={`/admin/products/${product.id}`}
                              className="font-medium text-foreground hover:text-primary"
                            >
                              {product.name}
                            </Link>
                            <p className="text-[11px] tabular-nums text-muted">
                              {product.barcode}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-muted">
                        {product.category?.name ?? "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(product.price)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCount(product.quantity)}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={photoBusyId === product.id}
                            onClick={() => {
                              setPhotoTargetId(product.id);
                              rowPhotoInputRef.current?.click();
                            }}
                          >
                            {photoBusyId === product.id
                              ? "…"
                              : product.image_available
                                ? "Photo"
                                : "+ Photo"}
                          </Button>
                          <Input
                            type="number"
                            min="1"
                            step="1"
                            value={stockQtyByProduct[product.id] ?? ""}
                            onChange={(event) =>
                              setStockQtyByProduct((current) => ({
                                ...current,
                                [product.id]: event.target.value,
                              }))
                            }
                            placeholder="Qty"
                            aria-label={`Units to add for ${product.name}`}
                            className="h-8 w-20"
                          />
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={stockBusyId === product.id}
                            onClick={() => void handleAddStock(product.id)}
                          >
                            Add
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {pagination && pagination.pages > 1 && (
          <div className="flex items-center justify-between gap-3">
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
    </div>
  );
}
