// Register a new category (`/categories/new`).
//
// The create form moved here from the categories list. Store staff add to
// their own supermarket; admins pick the owning store.

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { PageHeader } from "@/components/ui/page-header";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { useAuth } from "@/components/auth/auth-provider";
import { useToast } from "@/components/ui/toast";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { isAdminRole, isProductRole, portalHref } from "@/lib/auth/roles";
import { createCategory, fetchSupermarkets } from "@/lib/api";
import type { Supermarket } from "@/types/api";

export default function NewCategoryPage() {
  const router = useRouter();
  const { user } = useAuth();
  const toast = useToast();
  const canManage = isProductRole(user?.role);
  const isAdmin = isAdminRole(user?.role);
  const { supermarketId: scopeSupermarketId } = useSupermarketScope();
  const categoriesHref = portalHref(user?.role, "/categories");

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [supermarkets, setSupermarkets] = useState<Supermarket[]>([]);
  const [createSupermarketId, setCreateSupermarketId] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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

  // Default the admin store picker to the currently scoped supermarket.
  useEffect(() => {
    if (scopeSupermarketId && scopeSupermarketId !== "all") {
      setCreateSupermarketId(scopeSupermarketId);
    }
  }, [scopeSupermarketId]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManage || !name.trim() || saving) return;

    const targetSupermarketId = isAdmin
      ? createSupermarketId || undefined
      : (user?.supermarket_id ?? undefined);
    if (!targetSupermarketId) {
      setFormError(
        isAdmin
          ? "Select the store this category belongs to, then add the category."
          : "Your account is not assigned to a store, so you cannot add categories. Ask an administrator to assign your account to your store.",
      );
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const categoryName = name.trim();
      await createCategory({
        name: categoryName,
        description: description.trim(),
        supermarketId: targetSupermarketId,
      });
      toast.success(`Category "${categoryName}" created.`);
      router.push(categoriesHref);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to save category.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-[900px] space-y-6">
      <SupermarketBrand />

      <div>
        <Link
          href={categoriesHref}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-foreground hover:underline"
        >
          <ArrowLeftIcon className="h-3 w-3" />
          All categories
        </Link>
        <PageHeader
          title="Register category"
          description="Create a category to group products for POS filtering and reporting."
        />
      </div>

      {!canManage ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted">
            Only managers, marketmasters, and administrators can register
            categories.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>New category</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1 space-y-1">
                <label className="text-xs font-medium text-muted">
                  Category Name
                </label>
                <Input
                  placeholder="e.g. Beverages, Fresh Produce, Spices"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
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
                  onChange={(event) => setDescription(event.target.value)}
                />
              </div>
              {isAdmin && (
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
              <Button
                type="submit"
                isLoading={saving}
                disabled={!name.trim() || (isAdmin && !createSupermarketId)}
              >
                + Add Category
              </Button>
            </form>
            {!isAdmin && (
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
    </div>
  );
}
