// Admin per-supermarket products (`/admin/management/:id/product`).
//
// Lists only this supermarket's products, registers new products under
// this supermarket with opening stock, and adds stock to existing
// products. Every write is assigned to this supermarket server-side too.

"use client";

import { use, useEffect, useState } from "react";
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
import { useProducts } from "@/hooks/useProducts";
import {
  addProductStock,
  createProduct,
  fetchCategories,
  fetchSupermarket,
} from "@/lib/api";
import { formatCount, formatMoney } from "@/lib/format";
import type { Category, Supermarket } from "@/types/api";
import { ManagementStoreHeader } from "../../management-header";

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

  const { data, loading, error, refresh } = useProducts({
    supermarketId: id,
    search: search.trim() || undefined,
    take: 200,
  });

  // Add-product form state
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [costPrice, setCostPrice] = useState("");
  const [quantity, setQuantity] = useState("0");
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Per-row add-stock state
  const [stockQtyByProduct, setStockQtyByProduct] = useState<
    Record<string, string>
  >({});
  const [stockBusyId, setStockBusyId] = useState<string | null>(null);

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
      setName("");
      setPrice("");
      setCostPrice("");
      setQuantity("0");
      setCategoryId("");
      setDescription("");
      setNotice(
        `Product "${created.name}" added to ${supermarket?.name ?? "this supermarket"} (barcode ${created.barcode ?? "assigned"}).`,
      );
      refresh();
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
      refresh();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to add stock.",
      );
    } finally {
      setStockBusyId(null);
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

  const products = data?.products ?? [];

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
            <Button type="submit" isLoading={creating}>
              Add product to {supermarket?.name ?? "this supermarket"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search this supermarket's products…"
          aria-label="Search products"
          className="max-w-md"
        />

        {loading && products.length === 0 ? (
          <SkeletonText lines={5} />
        ) : error ? (
          <Card>
            <CardContent className="space-y-3 p-6 text-center">
              <p className="text-sm text-danger">{error.message}</p>
              <Button variant="secondary" onClick={() => refresh()}>
                Try again
              </Button>
            </CardContent>
          </Card>
        ) : products.length === 0 ? (
          <EmptyState
            title="No products yet"
            description="Add the first product above — it will belong only to this supermarket."
          />
        ) : (
          <Card>
            <CardContent className="p-0">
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
                        <Link
                          href={`/admin/products/${product.id}`}
                          className="font-medium text-foreground hover:text-primary"
                        >
                          {product.name}
                        </Link>
                        <p className="text-[11px] tabular-nums text-muted">
                          {product.barcode}
                        </p>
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
      </div>
    </div>
  );
}
