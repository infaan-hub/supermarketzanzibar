// Categories management page (`/categories`).
//
// Lists categories with product counts, search, and Manager/Admin CRUD controls.

"use client";

import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { PageHeader } from "@/components/ui/page-header";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { useCategories } from "@/hooks/useCategories";
import { useAuth } from "@/components/auth/auth-provider";
import { useToast } from "@/components/ui/toast";
import { SupermarketScopeSelect } from "@/components/admin/supermarket-scope-select";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { isAdminRole, isProductRole } from "@/lib/auth/roles";
import {
  createCategory,
  deleteCategory,
  fetchSupermarkets,
  updateCategory,
} from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { Category, Supermarket } from "@/types/api";

export default function CategoriesPage() {
  const { user } = useAuth();
  const toast = useToast();
  // Admins, managers, and marketmasters can all add categories; the owning
  // supermarket differs per role (see handleSubmit).
  const canManage = isProductRole(user?.role);
  const isAdmin = isAdminRole(user?.role);
  const { supermarketId: scopeSupermarketId, setSupermarketId } =
    useSupermarketScope();
  const scopedSupermarketId =
    isAdmin && scopeSupermarketId !== "all" ? scopeSupermarketId : undefined;
  // Store staff (manager/marketmaster) always add to their own supermarket;
  // admins pick the target supermarket in the form itself.
  const ownSupermarketId = !isAdmin ? (user?.supermarket_id ?? null) : null;
  // Per-category manage rights mirror the server: admins manage any
  // category; store staff only their own supermarket's. Legacy platform
  // categories (no supermarket) are visible to everyone but admin-managed.
  const canManageRow = (c: Category) =>
    isAdmin ||
    (!!c.supermarketId && c.supermarketId === user?.supermarket_id);

  const [supermarkets, setSupermarkets] = useState<Supermarket[]>([]);
  const [createSupermarketId, setCreateSupermarketId] = useState("");

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetchSupermarkets()
      .then((response) => {
        if (!cancelled) setSupermarkets(response.supermarkets);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  // Default the admin form picker to the currently scoped supermarket.
  useEffect(() => {
    if (scopedSupermarketId) setCreateSupermarketId(scopedSupermarketId);
  }, [scopedSupermarketId]);

  const [search, setSearch] = useState("");
  const { data, loading, error, refresh } = useCategories(
    search.trim() || undefined,
    scopedSupermarketId,
  );

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const startEdit = (cat: Category) => {
    setEditingId(cat.id);
    setName(cat.name);
    setDescription(cat.description);
    setFormError(null);
  };

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setDescription("");
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !name.trim() || saving) return;
    setSaving(true);
    setFormError(null);
    try {
      const categoryName = name.trim();
      if (editingId) {
        await updateCategory(editingId, {
          name: categoryName,
          description: description.trim(),
        });
        toast.success(`Category renamed to "${categoryName}".`);
      } else {
        const targetSupermarketId = isAdmin
          ? createSupermarketId || undefined
          : ownSupermarketId ?? undefined;
        if (isAdmin && !targetSupermarketId) {
          setFormError(
            "Select the store this category belongs to, then add the category.",
          );
          return;
        }
        if (!isAdmin && !targetSupermarketId) {
          setFormError(
            "Your account is not assigned to a store, so you cannot add categories. Ask an administrator to assign your account to your store.",
          );
          return;
        }
        await createCategory({
          name: categoryName,
          description: description.trim(),
          supermarketId: targetSupermarketId,
        });
        toast.success(`Category "${categoryName}" created.`);
        // Admins: jump the list filter to the store just added to so the
        // new category is visible immediately.
        if (isAdmin && targetSupermarketId) {
          setSupermarketId(targetSupermarketId);
        }
      }
      resetForm();
      refresh();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to save category.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cat: Category) => {
    if (!canManage) return;
    if (
      !window.confirm(
        `Delete category "${cat.name}"? Products in this category will become uncategorized.`,
      )
    ) {
      return;
    }
    try {
      await deleteCategory(cat.id);
      toast.success(`Category "${cat.name}" deleted.`);
      if (editingId === cat.id) resetForm();
      refresh();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to delete category.",
      );
    }
  };

  const categories = data?.categories ?? [];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <SupermarketBrand />

      <PageHeader
        title="Categories"
        description="Organize products for POS filtering and reporting."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SupermarketScopeSelect />
            <Input
              placeholder="Search categories…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:w-72"
            />
          </div>
        }
      />

      {canManage && (
        <Card>
          <CardContent className="p-5">
            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1 space-y-1">
                <label className="text-xs font-medium text-muted">
                  {editingId ? "Edit Category Name" : "New Category Name"}
                </label>
                <Input
                  placeholder="e.g. Beverages, Fresh Produce, Spices"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="flex-[1.5] space-y-1">
                <label className="text-xs font-medium text-muted">
                  Description (optional)
                </label>
                <Input
                  placeholder="Short description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              {!editingId && isAdmin && (
                <div className="space-y-1 sm:w-56">
                  <label
                    htmlFor="new-category-supermarket"
                    className="text-xs font-medium text-muted"
                  >
                    Supermarket *
                  </label>
                  <Select
                    id="new-category-supermarket"
                    value={createSupermarketId}
                    onChange={(event) =>
                      setCreateSupermarketId(event.target.value)
                    }
                    required
                    aria-label="Store for new category"
                  >
                    <option value="" disabled>
                      Select store…
                    </option>
                    {supermarkets.map((supermarket) => (
                      <option key={supermarket.id} value={supermarket.id}>
                        {supermarket.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
              <div className="flex gap-2">
                <Button
                  type="submit"
                  isLoading={saving}
                  disabled={
                    !name.trim() ||
                    (!editingId && isAdmin && !createSupermarketId)
                  }
                >
                  {editingId ? "Update" : "+ Add Category"}
                </Button>
                {editingId && (
                  <Button type="button" variant="secondary" onClick={resetForm}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
            {!editingId && !isAdmin && (
              <p className="mt-2 text-xs text-muted">
                The new category will belong to your store.
              </p>
            )}
            {formError && (
              <p className="mt-2 text-sm text-danger">{formError}</p>
            )}
          </CardContent>
        </Card>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Card key={i} className="h-40">
              <Skeleton className="h-full w-full" />
            </Card>
          ))}
        </div>
      ) : error ? (
        <EmptyState
          title="Unable to load categories"
          description={`${error.message} You can still add a category above.`}
          action={
            <Button variant="secondary" onClick={refresh}>
              Try again
            </Button>
          }
        />
      ) : categories.length === 0 ? (
        <EmptyState
          title="No categories found"
          description={
            canManage
              ? "Create a category above to start grouping products."
              : "Categories will appear here once they are added."
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {categories.map((c) => (
            <Card key={c.id} className="flex h-full flex-col overflow-hidden">
              {/* Plain div (not CardContent): CardContent's base pt-0 would
                  override top padding, making top=0 vs 20px on other sides.
                  p-5 alone gives the standard 20px on all four sides. */}
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="line-clamp-2 font-display text-base font-semibold text-foreground">
                    {c.name}
                  </h3>
                  <Badge variant="secondary" className="shrink-0">
                    {c.productCount} {c.productCount === 1 ? "item" : "items"}
                  </Badge>
                </div>
                <p className="mt-1.5 line-clamp-2 min-h-10 text-sm text-muted">
                  {c.description || "No description"}
                </p>
                <div className="mt-auto flex items-center justify-between pt-4 text-xs text-muted">
                  <span>Added {formatDate(c.createdAt)}</span>
                  {canManageRow(c) && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => startEdit(c)}
                        className="font-medium text-primary hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(c)}
                        className="font-medium text-danger hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
