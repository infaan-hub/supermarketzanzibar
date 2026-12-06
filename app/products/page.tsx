// Products catalogue page (`/products`, `/market/products`, `/admin/products`).
//
// Live search, category & low-stock filtering, inline product registration with
// photo upload and automatic category-driven department/shelf/column/3D-shape
// routing (manual overrides stay under Advanced placement), card-level photo
// preview & quick upload, and drill-down into product detail.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ArrowRightIcon, StarIcon } from "@/components/ui/icons";
import { useAuth } from "@/components/auth/auth-provider";
import { useProducts } from "@/hooks/useProducts";
import { SupermarketScopeSelect } from "@/components/admin/supermarket-scope-select";
import { SupermarketSummary } from "@/components/admin/supermarket-summary";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { useCategories } from "@/hooks/useCategories";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import {
  createProduct,
  fetchShelves,
  fetchSupermarketsSummary,
  uploadProductImage,
} from "@/lib/api";
import { isAdminRole, isManagerOnlyRole, isMarketMasterRole, isProductRole, portalHref } from "@/lib/auth/roles";
import { getAssetEntry, resolveProductAsset } from "@/lib/digital-twin/asset-manifest";
import {
  SUGGESTED_CATEGORY_NAMES,
  planCategoryShelfPlacement,
  resolveCategoryRoute,
  resolveCategoryRouteAsset,
  type ProductCategoryRoute,
} from "@/lib/product-category-routing";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Product, ShelfRecord, SupermarketSummaryRow } from "@/types/api";

export default function ProductsPage() {
  const { user } = useAuth();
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
  const [categoryId, setCategoryId] = useState("");
  const [stockFilter, setStockFilter] = useState<"all" | "low" | "out">("all");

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

  // Optional shelf placement during registration
  const [shelves, setShelves] = useState<ShelfRecord[]>([]);
  const [newDepartmentId, setNewDepartmentId] = useState("");
  const [newShelfId, setNewShelfId] = useState("");
  const [newPositionId, setNewPositionId] = useState("");
  const [newRowNumber, setNewRowNumber] = useState("1");
  const [advancedPlacementOpen, setAdvancedPlacementOpen] = useState(false);
  const [manualPlacement, setManualPlacement] = useState(false);

  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);
  const [uploadingCardId, setUploadingCardId] = useState<string | null>(null);
  const [imageBustByProductId, setImageBustByProductId] = useState<
    Record<string, string>
  >({});

  const {
    data: categoriesData,
    loading: catsLoading,
    error: catsError,
  } = useCategories();
  const { data, loading, error, refresh } = useProducts({
    categoryId: categoryId || undefined,
    supermarketId: scopedSupermarketId,
    take: 200,
  });

  useEffect(() => {
    let cancelled = false;
    fetchShelves()
      .then((res) => {
        if (!cancelled) setShelves(res.shelves ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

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
  const allProducts = useMemo(() => data?.products ?? [], [data]);

  const shelfDepartments = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    for (const shelf of shelves) {
      if (shelf.department && !map.has(shelf.department.id)) {
        map.set(shelf.department.id, shelf.department);
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }, [shelves]);

  const shelvesInDepartment = useMemo(() => {
    if (!newDepartmentId) return [];
    return shelves.filter((s) => s.department.id === newDepartmentId);
  }, [shelves, newDepartmentId]);

  const selectedShelf = useMemo(
    () => shelvesInDepartment.find((s) => s.id === newShelfId) ?? null,
    [shelvesInDepartment, newShelfId],
  );

  const selectedNewCategoryName = useMemo(
    () => categories.find((c) => c.id === newCategoryId)?.name ?? null,
    [categories, newCategoryId],
  );

  const categoryRoute = useMemo(
    () => resolveCategoryRoute(selectedNewCategoryName),
    [selectedNewCategoryName],
  );

  const autoRouteAsset = useMemo(
    () => resolveCategoryRouteAsset(selectedNewCategoryName, newName),
    [selectedNewCategoryName, newName],
  );

  const effectiveAssetKey = autoRouteAsset.assetKey;
  const effectiveAssetEntry = autoRouteAsset.entry;

  const categoryRouteById = useMemo(() => {
    const map = new Map<string, ProductCategoryRoute | null>();
    for (const category of categories) {
      map.set(category.id, resolveCategoryRoute(category.name));
    }
    return map;
  }, [categories]);

  const routedDepartment = useMemo(
    () =>
      shelfDepartments.find(
        (department) => department.code === categoryRoute?.departmentCode,
      ) ?? null,
    [shelfDepartments, categoryRoute],
  );

  const selectedDepartment = useMemo(
    () =>
      shelfDepartments.find(
        (department) => department.id === newDepartmentId,
      ) ?? null,
    [shelfDepartments, newDepartmentId],
  );

  const selectedPosition = useMemo(
    () =>
      selectedShelf?.positions.find((pos) => pos.id === newPositionId) ?? null,
    [selectedShelf, newPositionId],
  );

  const autoPlacementPlan = useMemo(() => {
    if (!categoryRoute || shelves.length === 0) return null;
    return planCategoryShelfPlacement(categoryRoute, shelves);
  }, [categoryRoute, shelves]);

  useEffect(() => {
    if (manualPlacement || !categoryRoute || !autoPlacementPlan) return;

    if (
      autoPlacementPlan.status === "free-position" ||
      autoPlacementPlan.status === "new-column"
    ) {
      setNewDepartmentId(autoPlacementPlan.departmentId ?? "");
      setNewShelfId(autoPlacementPlan.shelfId ?? "");
      setNewPositionId(autoPlacementPlan.positionId ?? "");
      return;
    }

    if (autoPlacementPlan.status === "full") {
      setNewDepartmentId(autoPlacementPlan.departmentId ?? "");
      setNewShelfId(autoPlacementPlan.shelfId ?? "");
      setNewPositionId("");
      return;
    }

    setNewDepartmentId("");
    setNewShelfId("");
    setNewPositionId("");
  }, [manualPlacement, categoryRoute, autoPlacementPlan]);

  const handleNewCategoryChange = (value: string) => {
    setNewCategoryId(value);
    setManualPlacement(false);
    setNewDepartmentId("");
    setNewShelfId("");
    setNewPositionId("");
    setNewRowNumber("1");
  };

  const resetPlacementToAuto = () => {
    setManualPlacement(false);
    setNewDepartmentId("");
    setNewShelfId("");
    setNewPositionId("");
    setNewRowNumber("1");
  };

  const usingFallbackShelf =
    !manualPlacement &&
    autoPlacementPlan !== null &&
    (autoPlacementPlan.status === "free-position" ||
      autoPlacementPlan.status === "new-column") &&
    autoPlacementPlan.isFallbackShelf;

  const placementSummary = (() => {
    if (!selectedNewCategoryName) {
      return "Select a category to auto-fill the department, shelf, first free column, and product type.";
    }
    if (!categoryRoute) {
      return "This category has no shelf route. Use Advanced placement or pick a shelf-aligned category.";
    }
    if (shelves.length === 0) {
      return "Waiting for the shelf layout to load…";
    }
    if (autoPlacementPlan?.status === "department-missing") {
      return `Department ${categoryRoute.departmentCode} is not in the loaded shelf layout. Use Advanced placement.`;
    }
    if (!newShelfId) {
      return "No shelf could be selected automatically. Use Advanced placement.";
    }
    if (!newPositionId) {
      if (autoPlacementPlan?.status === "full") {
        return `All shelves in ${selectedDepartment?.name ?? categoryRoute.departmentCode} are full. The product will be saved without a shelf placement.`;
      }
      return "No free column is available. Use Advanced placement.";
    }
    const shelfCode = selectedShelf?.shelfCode ?? newShelfId;
    if (newPositionId === "__NEW_COLUMN__") {
      return `A new column will be created on ${shelfCode}${usingFallbackShelf ? " (another shelf in the same department)" : ""}.`;
    }
    if (selectedPosition) {
      const prefix = manualPlacement ? "Selected column" : "First free column";
      const fallback = usingFallbackShelf
        ? ` — using another shelf in ${categoryRoute.departmentCode}`
        : "";
      return `${prefix}: Col ${selectedPosition.slotIndex + 1} (${selectedPosition.positionCode}) on ${shelfCode}${fallback}.`;
    }
    return `Column selected on ${shelfCode}.`;
  })();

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
    setCreateNotice(null);
    try {
      const hasShelfPlacement = Boolean(newShelfId && newPositionId);
      const created = await createProduct({
        name: newName.trim(),
        price: newPrice.trim(),
        costPrice: newCostPrice.trim() || undefined,
        quantity: Math.max(0, Number.parseInt(newQuantity || "0", 10) || 0),
        categoryId: newCategoryId || null,
        supermarketId: createSupermarketId ?? undefined,
        description: newDescription.trim() || undefined,
        assetKey: effectiveAssetKey || null,
        shelfPlacement: hasShelfPlacement
          ? {
              shelfId: newShelfId,
              positionId: newPositionId,
              rowNumber: Number.parseInt(newRowNumber || "1", 10) || 1,
            }
          : undefined,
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
      setNewDepartmentId("");
      setNewShelfId("");
      setNewPositionId("");
      setNewRowNumber("1");
      setManualPlacement(false);
      setAdvancedPlacementOpen(false);
      setShowCreate(false);
      setCreateNotice(
        `Product "${created.name}" registered${imageUploaded ? " with photo" : ""}${hasShelfPlacement ? " and placed on the shelf" : ""} (Barcode: ${created.barcode ?? "assigned"}).`,
      );
      refresh();
      fetchShelves()
        .then((res) => setShelves(res.shelves ?? []))
        .catch(() => undefined);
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
    setCreateNotice(null);
    try {
      const res = await uploadProductImage(product.id, file);
      setImageBustByProductId((prev) => ({
        ...prev,
        [product.id]: res.updatedAt || String(Date.now()),
      }));
      setCreateNotice(`Photo updated for "${product.name}".`);
      refresh();
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Unable to upload product photo.",
      );
    } finally {
      setUploadingCardId(null);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allProducts.filter((p) => {
      if (stockFilter === "low" && p.quantity > settings.lowStockThreshold) {
        return false;
      }
      if (stockFilter === "out" && p.quantity > 0) {
        return false;
      }
      if (!q) return true;
      const placementMatch = (p.shelfPlacements ?? []).some(
        (sp) =>
          sp.departmentName.toLowerCase().includes(q) ||
          sp.departmentCode.toLowerCase().includes(q) ||
          sp.shelfCode.toLowerCase().includes(q) ||
          sp.positionCode.toLowerCase().includes(q),
      );
      return (
        p.name.toLowerCase().includes(q) ||
        (p.barcode ?? "").toLowerCase().includes(q) ||
        (p.category?.name ?? "").toLowerCase().includes(q) ||
        (p.supplier?.companyName ?? "").toLowerCase().includes(q) ||
        placementMatch
      );
    });
  }, [allProducts, search, stockFilter, settings.lowStockThreshold]);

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
        description={`${filteredProducts.length} of ${allProducts.length} active products. Register a product, pick a category, and the department, shelf, first free column, and 3D shape are filled automatically.`}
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

      {createNotice && (
        <div className="rounded-lg border border-success/25 bg-success/10 px-4 py-2.5 text-sm text-success">
          {createNotice}
        </div>
      )}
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
                {/* Left: Product Fields, Automatic Routing, Advanced Placement & Image Picker */}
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
                      onChange={(e) => handleNewCategoryChange(e.target.value)}
                      aria-label="Product category"
                    >
                      <option value="">Uncategorized (manual placement)</option>
                      {categories.map((c) => {
                        const route = categoryRouteById.get(c.id);
                        return (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {route
                              ? ` — auto ${route.shelfCode}`
                              : " — manual placement"}
                          </option>
                        );
                      })}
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

                  {/* Automatic category to department to shelf to product-type routing */}
                  <div
                    className={cn(
                      "space-y-2 rounded-lg border p-3.5",
                      categoryRoute
                        ? "border-success/25 bg-success/5"
                        : "border-warning/25 bg-warning/5",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          Automatic shelf routing
                        </span>
                        {categoryRoute ? (
                          <Badge variant="success">Auto</Badge>
                        ) : (
                          <Badge variant="warning">Not mapped</Badge>
                        )}
                        {manualPlacement && (
                          <Badge variant="warning">Manual placement</Badge>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setAdvancedPlacementOpen((value) => !value)
                        }
                      >
                        {advancedPlacementOpen
                          ? "Hide advanced"
                          : "Advanced placement"}
                      </Button>
                    </div>

                    {!selectedNewCategoryName ? (
                      <p className="text-[11px] text-muted">
                        Select a category and the form will fill the department,
                        shelf, first free column, and 3D product type
                        automatically.
                      </p>
                    ) : categoryRoute ? (
                      <div className="space-y-1">
                        <p className="text-sm text-foreground">
                          <span className="font-semibold">
                            {routedDepartment?.name ??
                              autoRouteAsset.entry.departmentLabel ??
                              categoryRoute.departmentCode}
                          </span>
                          <span className="mx-1.5 text-muted"><ArrowRightIcon className="h-4 w-4" /></span>
                          <span className="font-mono text-xs">
                            {categoryRoute.shelfCode}
                          </span>
                          <span className="mx-1.5 text-muted"><ArrowRightIcon className="h-4 w-4" /></span>
                          <span className="font-semibold">
                            {effectiveAssetEntry.name}
                          </span>
                        </p>
                        <p className="text-[11px] text-muted">
                          {placementSummary}
                        </p>
                        {manualPlacement && (
                          <p className="text-[11px] text-warning">
                            Advanced placement is overriding the automatic
                            shelf for this product.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p className="text-sm text-foreground">
                          This category is not linked to a shelf route yet.
                        </p>
                        <p className="text-[11px] text-muted">
                          Choose a shelf-aligned category such as{" "}
                          <span className="font-medium">
                            Staples &amp; Grains
                          </span>
                          ,{" "}
                          <span className="font-medium">
                            Soft Drinks &amp; Juices
                          </span>
                          , or <span className="font-medium">Bakery</span>, or
                          set the department, shelf, column, and product type
                          under Advanced placement.{" "}
                          <Link
                            href="/categories"
                            className="font-medium text-primary hover:underline"
                          >
                            Manage categories
                          </Link>
                          .
                        </p>
                        <details className="mt-1 text-[11px] text-muted">
                          <summary className="cursor-pointer font-medium text-foreground">
                            View all 18 shelf-aligned categories
                          </summary>
                          <ul className="mt-1 grid grid-cols-1 gap-0.5 sm:grid-cols-2">
                            {SUGGESTED_CATEGORY_NAMES.map((name) => (
                              <li key={name}>• {name}</li>
                            ))}
                          </ul>
                        </details>
                      </div>
                    )}
                  </div>

                  {advancedPlacementOpen && (
                    <div className="space-y-3 rounded-lg border border-border bg-surface-subtle/60 p-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-foreground">
                            Advanced placement &amp; product type
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted">
                            Auto-routing is on by default. Change any field
                            below to override it for this product only.
                          </p>
                        </div>
                        {manualPlacement && categoryRoute && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={resetPlacementToAuto}
                          >
                            Reset placement to auto
                          </Button>
                        )}
                      </div>

                      {shelfDepartments.length > 0 ? (
                        <div className="space-y-2">
                          <p className="text-xs font-semibold text-foreground">
                            Shelf placement
                          </p>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <Select
                              value={newDepartmentId}
                              onChange={(e) => {
                                setManualPlacement(true);
                                setNewDepartmentId(e.target.value);
                                setNewShelfId("");
                                setNewPositionId("");
                              }}
                              aria-label="Shelf department"
                            >
                              <option value="">Select department…</option>
                              {shelfDepartments.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.name} ({d.code})
                                </option>
                              ))}
                            </Select>

                            <Select
                              value={newShelfId}
                              disabled={!newDepartmentId}
                              onChange={(e) => {
                                setManualPlacement(true);
                                setNewShelfId(e.target.value);
                                setNewPositionId("");
                              }}
                              aria-label="Shelf fixture"
                            >
                              <option value="">Select shelf…</option>
                              {shelvesInDepartment.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.shelfCode} — {s.shelfName}
                                </option>
                              ))}
                            </Select>

                            <Select
                              value={newPositionId}
                              disabled={!newShelfId}
                              onChange={(e) => {
                                setManualPlacement(true);
                                setNewPositionId(e.target.value);
                              }}
                              aria-label="Shelf column"
                            >
                              <option value="">Select column…</option>
                              {(selectedShelf?.positions ?? []).map((pos) => {
                                const occupied =
                                  Boolean(pos.product) && pos.quantity > 0;
                                return (
                                  <option
                                    key={pos.id}
                                    value={pos.id}
                                    disabled={occupied}
                                  >
                                    Col {pos.slotIndex + 1} ({pos.positionCode}) —{" "}
                                    {occupied
                                      ? `Occupied: ${pos.product?.name}`
                                      : pos.product
                                        ? `Empty (${pos.product.name})`
                                        : "Available"}
                                  </option>
                                );
                              })}
                              {selectedShelf &&
                                selectedShelf.positions.length < 12 && (
                                  <option value="__NEW_COLUMN__">
                                    + Add New Column (Col{" "}
                                    {selectedShelf.positions.length + 1})
                                  </option>
                                )}
                            </Select>

                            <Select
                              value={newRowNumber}
                              disabled={!newPositionId}
                              onChange={(e) => setNewRowNumber(e.target.value)}
                              aria-label="Shelf rows"
                            >
                              <option value="1">Row 1 (Bottom row)</option>
                              <option value="2">Rows 1–2 (2 rows)</option>
                              <option value="3">Rows 1–3 (3 rows)</option>
                              <option value="4">Rows 1–4 (All 4 rows)</option>
                            </Select>
                          </div>
                          <p className="text-[11px] text-muted">
                            Changing department, shelf, or column switches this
                            product to manual placement. Use “Reset placement
                            to auto” to return to the category route.
                          </p>
                        </div>
                      ) : (
                        <p className="text-[11px] text-warning">
                          Shelf layout is not loaded. The product will be saved
                          without a shelf placement unless the layout becomes
                          available.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Product Image Picker (Stages Locally for Live 3D Preview Before Upload) */}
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
                          Product Image (previewed live on 3D shape before upload)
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

      {/* Keep the search and filters easy to scan on narrow screens. */}
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_14rem_11rem] lg:items-end">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Input
            placeholder="Search Marketplace products, categories, barcode, or shelf…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 w-full rounded-full border-white/10 bg-[#141416] pr-12 pl-5 text-base text-white placeholder:text-[#71717a] sm:text-sm"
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
        <div className="min-w-0">
          <label
            htmlFor="product-category-filter"
            className="mb-1 block text-xs font-medium text-muted lg:sr-only"
          >
            Category
          </label>
          <Select
            id="product-category-filter"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="h-11 w-full text-sm"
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
        <div className="min-w-0">
          <label
            htmlFor="product-stock-filter"
            className="mb-1 block text-xs font-medium text-muted lg:sr-only"
          >
            Stock level
          </label>
          <Select
            id="product-stock-filter"
            value={stockFilter}
            onChange={(e) =>
              setStockFilter(e.target.value as "all" | "low" | "out")
            }
            className="h-11 w-full text-sm"
            aria-label="Filter by stock level"
          >
            <option value="all">All Stock Levels</option>
            <option value="low">
              Low Stock (≤ {settings.lowStockThreshold})
            </option>
            <option value="out">Out of Stock (0)</option>
          </Select>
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
              {filteredProducts.length}+ New
            </span>{" "}
            products stocked across Marketplace shelves
          </p>
        </div>
      </div>

      {filteredProducts.length === 0 ? (
        <EmptyState
          title="No products match"
          description={
            canManageProducts
              ? "Try adjusting your search or filter, or register a new product."
              : "Try adjusting your search or category filter."
          }
          action={
            canManageProducts ? (
              <Button size="sm" onClick={() => setShowCreate(true)}>
                Register Product
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-x-3 gap-y-12 pt-10 sm:gap-x-5 sm:gap-y-14 lg:grid-cols-3 xl:grid-cols-4">
          {filteredProducts.map((p) => (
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
  const primaryPlacement = product.shelfPlacements?.[0] ?? null;
  const extraPlacements = Math.max(0, (product.shelfPlacements?.length ?? 0) - 1);
  const shapeEntry = product.assetKey
    ? getAssetEntry(product.assetKey)
    : resolveProductAsset(product.name, product.category?.name);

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

      {/* Compact 3D Shape & Shelf Location Pill */}
      <div className="mt-2.5 space-y-1.5 text-left">
        {shapeEntry && (
          <div className="truncate rounded-full bg-white/[0.04] px-2 py-1 text-center text-[9px] text-muted sm:px-2.5 sm:text-[10px]">
            3D: <span className="font-semibold text-[#e4e4e7]">{shapeEntry.name}</span>
          </div>
        )}

        {primaryPlacement && (
          <div className="truncate rounded-full border border-[#4CAF50]/25 bg-[#4CAF50]/10 px-2 py-1 text-center text-[9px] text-white sm:px-2.5 sm:text-[10px]">
            <span className="font-semibold text-[#4CAF50]">
              {primaryPlacement.departmentCode}
            </span>{" "}
            · {primaryPlacement.shelfCode} · Col {primaryPlacement.columnNumber} ·{" "}
            {primaryPlacement.activeRowLabel}
            {extraPlacements > 0 ? ` (+${extraPlacements})` : ""}
          </div>
        )}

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
