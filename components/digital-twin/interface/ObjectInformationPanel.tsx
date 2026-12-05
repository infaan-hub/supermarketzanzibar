"use client";

import * as React from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { findAreaByCode } from "@/lib/digital-twin/spatial-plan";
import { INVENTORY_STATE_STYLES } from "@/lib/digital-twin/inventory-state";
import { ProductInspection } from "@/components/digital-twin/products/ProductInspection";
import { useAuth } from "@/components/auth/auth-provider";
import { normalizeRole, portalHref } from "@/lib/auth/roles";
import type {
  DigitalTwinSnapshot,
  TwinSelection,
  TwinShelfNode,
  TwinShelfPositionNode,
} from "@/types/digital-twin";

export function ObjectInformationPanel({
  snapshot,
  selection,
  canRestock,
  onSelectShelf,
  onSelectProduct,
  onInspectProductCloseUp,
  onRestockShelfPosition,
  onAddShelfColumn,
  onTransferFromWarehouse,
  onClose,
}: {
  snapshot: DigitalTwinSnapshot;
  selection: TwinSelection;
  canRestock: boolean;
  onSelectShelf: (shelf: TwinShelfNode) => void;
  onSelectProduct: (pos: TwinShelfPositionNode) => void;
  onInspectProductCloseUp?: (pos: TwinShelfPositionNode) => void;
  onRestockShelfPosition: (
    positionId: string,
    quantity: number,
    allowAddColumn?: boolean,
  ) => Promise<void>;
  onAddShelfColumn?: (
    shelfId: string,
    sourcePositionId?: string,
  ) => Promise<void>;
  onTransferFromWarehouse: (
    warehouseLocationId: string,
    targetShelfPositionId: string,
    quantity: number,
  ) => Promise<void>;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const href = (path: string) => portalHref(user?.role, path);
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [transferQty, setTransferQty] = React.useState("10");
  const [targetShelfPosId, setTargetShelfPosId] = React.useState("");

  React.useEffect(() => {
    setActionError(null);
  }, [selection]);

  const handleRestock = async (
    positionId: string,
    quantity: number,
    allowAddColumn = false,
  ) => {
    setBusy(true);
    setActionError(null);
    try {
      await onRestockShelfPosition(positionId, quantity, allowAddColumn);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Restock transfer failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddCol = async (shelfId: string, sourcePositionId?: string) => {
    if (!onAddShelfColumn) return;
    setBusy(true);
    setActionError(null);
    try {
      await onAddShelfColumn(shelfId, sourcePositionId);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Unable to add shelf column.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (!selection) {
    return (
      <div className="space-y-4 p-4 text-sm">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            {snapshot.store?.name ?? "Supermarket Zanzibar"}
          </h2>
          <p className="mt-1 text-xs text-muted">
            Select any department, shelf, product, or warehouse rack in the
            viewport to inspect stock levels and restock shelves.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border">
          <div className="bg-white p-3">
            <p className="text-[11px] text-muted">Tracked SKUs</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">
              {snapshot.summary.totalProducts}
            </p>
          </div>
          <div className="bg-white p-3">
            <p className="text-[11px] text-muted">Shelves</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">
              {snapshot.shelves.length}
            </p>
          </div>
          <div className="bg-white p-3">
            <p className="text-[11px] text-muted">Shelf units</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">
              {snapshot.summary.totalShelfUnits}
            </p>
          </div>
          <div className="bg-white p-3">
            <p className="text-[11px] text-muted">Warehouse units</p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">
              {snapshot.summary.totalWarehouseUnits}
            </p>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <p className="text-xs font-medium text-muted">Shortcuts</p>
          <div className="grid grid-cols-2 gap-2">
            <Link
              href={href("/pos")}
              className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-3 text-xs font-medium text-white transition-colors hover:bg-primary-hover"
            >
              Open POS
            </Link>
            {normalizeRole(user?.role) !== "manager" &&
              normalizeRole(user?.role) !== "admin" && (
                <>
                  <Link
                    href={href("/warehouse")}
                    className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-medium text-foreground transition-colors hover:border-border-hover hover:bg-surface-subtle"
                  >
                    Warehouse
                  </Link>
                  <Link
                    href={href("/shelves")}
                    className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-medium text-foreground transition-colors hover:border-border-hover hover:bg-surface-subtle"
                  >
                    Shelves
                  </Link>
                  <Link
                    href={href("/purchase-orders")}
                    className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-white px-3 text-xs font-medium text-foreground transition-colors hover:border-border-hover hover:bg-surface-subtle"
                  >
                    Purchase orders
                  </Link>
                </>
              )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-teal-700">
          {selection.type === "department"
            ? "Department"
            : selection.type === "shelf"
              ? "Shelf Inspection"
              : selection.type === "product"
                ? "Product Inspection"
                : "Warehouse Location"}
        </span>
        <Button size="sm" variant="ghost" onClick={onClose} className="h-7 px-2">
          Close
        </Button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {actionError && (
          <div className="rounded-md border border-danger/25 bg-danger/10 p-2.5 text-xs text-danger">
            {actionError}
          </div>
        )}

        {/* DEPARTMENT INSPECTOR */}
        {selection.type === "department" && (() => {
          const area = findAreaByCode(selection.departmentCode);
          const dept = snapshot.departments.find(
            (d) => d.code.toUpperCase() === selection.departmentCode.toUpperCase(),
          );
          const deptShelves = snapshot.shelves.filter(
            (s) =>
              s.departmentCode.toUpperCase() ===
              selection.departmentCode.toUpperCase(),
          );

          return (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold">
                  {dept?.name ?? area?.name ?? selection.departmentCode}
                </h3>
                <p className="text-xs text-muted">
                  {dept?.description ?? area?.description}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg border border-border bg-surface-subtle p-2.5">
                  <p className="text-[11px] text-muted">Shelves</p>
                  <p className="font-display text-base font-bold">
                    {deptShelves.length}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-surface-subtle p-2.5">
                  <p className="text-[11px] text-muted">Total Units</p>
                  <p className="font-display text-base font-bold">
                    {dept?.totalUnits ?? 0}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-surface-subtle p-2.5">
                  <p className="text-[11px] text-muted">Low Stock</p>
                  <p className="font-display text-base font-bold text-warning">
                    {dept?.lowStockCount ?? 0}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-surface-subtle p-2.5">
                  <p className="text-[11px] text-muted">Out of Stock</p>
                  <p className="font-display text-base font-bold text-danger">
                    {dept?.outOfStockCount ?? 0}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-foreground">
                  Department Shelves
                </p>
                {deptShelves.length === 0 ? (
                  <p className="text-xs text-muted">
                    No shelves configured in this area.
                  </p>
                ) : (
                  deptShelves.map((shelf) => (
                    <button
                      key={shelf.id}
                      type="button"
                      onClick={() => onSelectShelf(shelf)}
                      className="flex w-full items-center justify-between rounded-lg border border-border bg-white px-3 py-2 text-left text-xs hover:bg-surface-subtle"
                    >
                      <div>
                        <p className="font-mono font-bold text-teal-800">
                          {shelf.code}
                        </p>
                        <p className="text-[11px] text-muted">{shelf.name}</p>
                      </div>
                      <Badge variant="secondary">{shelf.totalUnits} u</Badge>
                    </button>
                  ))
                )}
              </div>
            </div>
          );
        })()}

        {/* SHELF INSPECTOR */}
        {selection.type === "shelf" && (() => {
          const shelf = snapshot.shelves.find((s) => s.id === selection.shelfId);
          if (!shelf) {
            return <p className="text-xs text-muted">Shelf record not found.</p>;
          }
          const style = INVENTORY_STATE_STYLES[shelf.visualState];
          return (
            <div className="space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge variant={style.badgeTone}>{style.label}</Badge>
                  <span className="font-mono text-xs text-muted">
                    {shelf.code}
                  </span>
                </div>
                <h3 className="font-display text-lg font-bold">{shelf.name}</h3>
                <p className="text-xs text-muted">
                  Department: {shelf.departmentName}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg border border-border bg-surface-subtle p-2.5">
                  <p className="text-[11px] text-muted">Total Units / Cap</p>
                  <p className="font-display text-base font-bold tabular-nums">
                    {shelf.totalUnits} / {shelf.capacity}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-surface-subtle p-2.5">
                  <p className="text-[11px] text-muted">Products Placed</p>
                  <p className="font-display text-base font-bold tabular-nums">
                    {shelf.productCount}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-surface-subtle p-2.5">
                  <p className="text-[11px] text-muted">Low Stock Slots</p>
                  <p className="font-display text-base font-bold text-warning tabular-nums">
                    {shelf.lowStockCount}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-surface-subtle p-2.5">
                  <p className="text-[11px] text-muted">Empty Positions</p>
                  <p className="font-display text-base font-bold tabular-nums">
                    {shelf.emptyPositions}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-border bg-white px-3 py-2 text-xs">
                Restocking Status:{" "}
                <strong
                  className={
                    shelf.restockNeeded ? "text-warning" : "text-success"
                  }
                >
                  {shelf.restockNeeded
                    ? "Replenishment Recommended"
                    : "Stocked"}
                </strong>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold">
                    4-Row Columns ({shelf.positions.length})
                  </p>
                  {canRestock &&
                    onAddShelfColumn &&
                    shelf.positions.length < 12 && (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-6 px-2 text-[10px]"
                        isLoading={busy}
                        onClick={() => void handleAddCol(shelf.id)}
                      >
                        + Add Column
                      </Button>
                    )}
                </div>
                {shelf.positions.map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => onSelectProduct(pos)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-white px-3 py-2 text-left text-xs hover:bg-surface-subtle"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">
                        {pos.product?.name ?? "Empty Column (4 Rows)"}
                      </p>
                      <p className="font-mono text-[10px] text-muted">
                        {pos.positionCode} · 4 rows · WH: {pos.warehouseQuantity}
                      </p>
                    </div>
                    <Badge
                      variant={
                        INVENTORY_STATE_STYLES[pos.visualState].badgeTone
                      }
                      className="text-[10px]"
                    >
                      {pos.quantity}/{pos.maximumCapacity}
                    </Badge>
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {/* PRODUCT INSPECTOR */}
        {selection.type === "product" && (() => {
          const allPositions = snapshot.shelves.flatMap((s) => s.positions);
          const pos = allPositions.find((p) => p.id === selection.positionId);
          if (!pos) {
            return (
              <p className="text-xs text-muted">
                Selected shelf position is no longer available.
              </p>
            );
          }
          const parentShelf = snapshot.shelves.find((s) => s.id === pos.shelfId);
          return (
            <ProductInspection
              position={pos}
              departmentName={parentShelf?.departmentName}
              shelfName={parentShelf?.name}
              canRestock={canRestock}
              onRestock={handleRestock}
              onAddSameProductColumn={
                onAddShelfColumn ? handleAddCol : undefined
              }
              onInspectCloseUp={onInspectProductCloseUp}
              restocking={busy}
            />
          );
        })()}

        {/* WAREHOUSE POSITION INSPECTOR */}
        {selection.type === "warehouse_position" && (() => {
          const allWh = snapshot.warehouseRacks.flatMap((r) => r.positions);
          const loc = allWh.find((p) => p.id === selection.locationId);
          if (!loc) {
            return (
              <p className="text-xs text-muted">
                Warehouse location not found.
              </p>
            );
          }

          const matchingShelfSlots = loc.product
            ? snapshot.shelves
                .flatMap((s) => s.positions)
                .filter((p) => p.product?.id === loc.product?.id)
            : [];

          const chosenTarget =
            targetShelfPosId || matchingShelfSlots[0]?.id || "";

          return (
            <div className="space-y-4">
              <div className="space-y-1">
                <Badge variant="secondary">
                  {loc.zoneCode} · {loc.locationType}
                </Badge>
                <h3 className="font-display text-lg font-bold">
                  {loc.rackCode} / {loc.levelCode} / {loc.positionCode}
                </h3>
                <p className="font-mono text-[11px] text-muted">
                  {loc.objectName}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg border border-border bg-surface-subtle p-2.5">
                  <p className="text-[11px] text-muted">Quantity Stored</p>
                  <p className="font-display text-base font-bold tabular-nums">
                    {loc.quantityOnHand} / {loc.capacity}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-surface-subtle p-2.5">
                  <p className="text-[11px] text-muted">Available Space</p>
                  <p className="font-display text-base font-bold tabular-nums">
                    {Math.max(0, loc.capacity - loc.quantityOnHand)}
                  </p>
                </div>
              </div>

              {loc.product ? (
                <div className="rounded-lg border border-border bg-white p-3 text-xs space-y-1">
                  <p className="text-muted">Stored Product</p>
                  <Link
                    href={href(`/products/${loc.product.id}`)}
                    className="block text-sm font-semibold text-primary hover:underline"
                  >
                    {loc.product.name}
                  </Link>
                  <p className="font-mono text-muted">{loc.product.barcode}</p>
                </div>
              ) : (
                <p className="text-xs text-muted">
                  This pallet slot is empty and ready for goods receiving.
                </p>
              )}

              {canRestock && loc.product && loc.quantityOnHand > 0 && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!chosenTarget) return;
                    const q = Number(transferQty);
                    if (!Number.isInteger(q) || q <= 0) return;
                    setBusy(true);
                    setActionError(null);
                    try {
                      await onTransferFromWarehouse(loc.id, chosenTarget, q);
                    } catch (err) {
                      setActionError(
                        err instanceof Error
                          ? err.message
                          : "Transfer failed.",
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="space-y-2.5 rounded-md border border-border bg-surface-subtle p-3"
                >
                  <p className="text-xs font-medium text-foreground">
                    Transfer to retail shelf
                  </p>
                  {matchingShelfSlots.length === 0 ? (
                    <p className="text-[11px] text-muted">
                      Assign this product to a shelf position on{" "}
                      <Link href={href("/shelves")} className="text-primary underline">
                        Shelves &amp; Locations
                      </Link>{" "}
                      before transferring.
                    </p>
                  ) : (
                    <>
                      <Select
                        value={chosenTarget}
                        onChange={(e) => setTargetShelfPosId(e.target.value)}
                      >
                        {matchingShelfSlots.map((slot) => (
                          <option key={slot.id} value={slot.id}>
                            {slot.shelfCode} · {slot.positionCode} (
                            {slot.quantity}/{slot.maximumCapacity})
                          </option>
                        ))}
                      </Select>
                      <div className="flex gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={loc.quantityOnHand}
                          value={transferQty}
                          onChange={(e) => setTransferQty(e.target.value)}
                          className="h-9"
                        />
                        <Button type="submit" size="sm" isLoading={busy}>
                          Move
                        </Button>
                      </div>
                    </>
                  )}
                </form>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
}
