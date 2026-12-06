// Admin per-supermarket categories (`/admin/management/:id/category`).
//
// Lists, creates, renames, and deletes only this supermarket's own
// categories. Products of this supermarket can use these categories (or
// platform categories); other supermarkets' categories never appear here.

"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { SkeletonText } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TrashIcon } from "@/components/ui/icons";
import { useCategories } from "@/hooks/useCategories";
import {
  createCategory,
  deleteCategory,
  fetchSupermarket,
  updateCategory,
} from "@/lib/api";
import { formatCount } from "@/lib/format";
import type { Supermarket } from "@/types/api";
import { ManagementStoreHeader } from "../../management-header";

export default function AdminManagementCategoriesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [supermarket, setSupermarket] = useState<Supermarket | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);

  const { data, loading, error, refresh } = useCategories(undefined, id);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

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

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setFormError(null);
    setNotice(null);
    try {
      const created = await createCategory({
        name: name.trim(),
        description: description.trim() || undefined,
        supermarketId: id,
      });
      setName("");
      setDescription("");
      setNotice(
        `Category "${created.name}" added to ${supermarket?.name ?? "this supermarket"}.`,
      );
      refresh();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to add this category.",
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleRename(categoryId: string) {
    if (busyId) return;
    setBusyId(categoryId);
    setFormError(null);
    setNotice(null);
    try {
      const updated = await updateCategory(categoryId, {
        name: editName.trim(),
      });
      setEditingId(null);
      setNotice(`Category renamed to "${updated.name}".`);
      refresh();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to rename category.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(
    categoryId: string,
    categoryName: string,
  ) {
    if (
      !window.confirm(
        `Delete category "${categoryName}"? Products using it will become uncategorized.`,
      )
    ) {
      return;
    }
    setBusyId(categoryId);
    setFormError(null);
    setNotice(null);
    try {
      await deleteCategory(categoryId);
      setNotice(`Category "${categoryName}" deleted.`);
      refresh();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Unable to delete category.",
      );
    } finally {
      setBusyId(null);
    }
  }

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

  const categories = data?.categories ?? [];

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
      {supermarket ? (
        <ManagementStoreHeader supermarket={supermarket} section="categories" />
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
          <CardTitle>Add category</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                placeholder="Category name *"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                aria-label="Category name"
              />
              <Input
                placeholder="Short description (optional)"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                aria-label="Category description"
              />
            </div>
            <Button type="submit" isLoading={creating}>
              Add category to {supermarket?.name ?? "this supermarket"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {loading && categories.length === 0 ? (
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
      ) : categories.length === 0 ? (
        <EmptyState
          title="No categories yet"
          description="Add the first category above — it will belong only to this supermarket."
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Category</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Products</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {categories.map((category) => (
                  <TableRow key={category.id}>
                    <TableCell>
                      {editingId === category.id ? (
                        <Input
                          value={editName}
                          onChange={(event) => setEditName(event.target.value)}
                          aria-label="New category name"
                          className="h-8 max-w-56"
                          autoFocus
                        />
                      ) : (
                        <span className="font-medium text-foreground">
                          {category.name}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted">
                      {category.description || "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatCount(category.productCount)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-2">
                        {editingId === category.id ? (
                          <>
                            <Button
                              size="sm"
                              disabled={
                                busyId === category.id || !editName.trim()
                              }
                              onClick={() => void handleRename(category.id)}
                            >
                              Save
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setEditingId(null)}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setEditingId(category.id);
                                setEditName(category.name);
                              }}
                            >
                              Rename
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busyId === category.id}
                              onClick={() =>
                                void handleDelete(category.id, category.name)
                              }
                              aria-label={`Delete ${category.name}`}
                            >
                              <TrashIcon className="h-4 w-4" />
                            </Button>
                          </>
                        )}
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
  );
}
