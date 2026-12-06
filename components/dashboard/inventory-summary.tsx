import { useId } from "react";
import type {
  DashboardInventory,
  DashboardSupermarketBreakdown,
} from "@/types/api";
import { LOW_STOCK_THRESHOLD } from "@/lib/inventory";
import {
  formatCount,
  formatMoney,
  formatMoneyAdaptive,
} from "@/lib/format";
import { Panel, PanelHeader, PanelLink } from "./panel";

function InventoryRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "warning" | "danger";
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd
        className={
          tone === "danger"
            ? "text-sm font-semibold tabular-nums text-danger"
            : tone === "warning"
              ? "text-sm font-semibold tabular-nums text-warning"
              : "text-sm font-semibold tabular-nums text-foreground"
        }
      >
        {value}
      </dd>
    </div>
  );
}

function StoreInventoryTable({
  stores,
  combined,
}: {
  stores: DashboardSupermarketBreakdown[];
  combined: DashboardInventory;
}) {
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead>
            <tr className="border-b border-border/70 text-muted">
              <th className="py-2.5 pl-4 pr-3 font-medium sm:pl-5">
                Supermarket
              </th>
              <th className="px-3 py-2.5 text-right font-medium">Active</th>
              <th className="px-3 py-2.5 text-right font-medium">Units</th>
              <th className="px-3 py-2.5 text-right font-medium">Low</th>
              <th className="px-3 py-2.5 text-right font-medium">Out</th>
              <th className="py-2.5 pl-3 pr-4 text-right font-medium sm:pr-5">
                Stock value
              </th>
            </tr>
          </thead>
          <tbody>
            {stores.map((store) => (
              <tr
                key={store.id}
                className="border-b border-border/50 last:border-0"
              >
                <td className="py-3 pl-4 pr-3 sm:pl-5">
                  <p className="truncate font-semibold text-foreground">
                    {store.name}
                  </p>
                  {store.location ? (
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {store.location}
                    </p>
                  ) : null}
                </td>
                <td className="px-3 py-3 text-right font-semibold tabular-nums text-foreground">
                  {formatCount(store.inventory.activeProducts)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-muted">
                  {formatCount(store.inventory.totalUnits)}
                </td>
                <td
                  className={
                    store.inventory.lowStockCount > 0
                      ? "px-3 py-3 text-right font-semibold tabular-nums text-warning"
                      : "px-3 py-3 text-right tabular-nums text-muted"
                  }
                >
                  {formatCount(store.inventory.lowStockCount)}
                </td>
                <td
                  className={
                    store.inventory.outOfStockCount > 0
                      ? "px-3 py-3 text-right font-semibold tabular-nums text-danger"
                      : "px-3 py-3 text-right tabular-nums text-muted"
                  }
                >
                  {formatCount(store.inventory.outOfStockCount)}
                </td>
                <td
                  className="py-3 pl-3 pr-4 text-right tabular-nums text-foreground sm:pr-5"
                  title={formatMoney(store.inventory.stockValue)}
                >
                  {formatMoneyAdaptive(store.inventory.stockValue)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="border-t border-border/70 px-4 py-2.5 text-[11px] leading-relaxed text-muted sm:px-5">
        Each supermarket includes its assigned products plus the shared
        catalogue, so shared products can appear under more than one
        supermarket. Combined catalogue:{" "}
        <span className="font-medium text-foreground">
          {formatCount(combined.activeProducts)} active products
        </span>{" "}
        · {formatCount(combined.totalUnits)} units ·{" "}
        <span title={formatMoney(combined.stockValue)}>
          {formatMoneyAdaptive(combined.stockValue)}
        </span>{" "}
        at cost.
      </p>
    </>
  );
}

export function InventorySummary({
  inventory,
  stores,
}: {
  inventory: DashboardInventory;
  stores?: DashboardSupermarketBreakdown[];
}) {
  const titleId = useId();
  const hasStoreBreakdown = Boolean(stores && stores.length > 0);

  return (
    <Panel aria-labelledby={titleId}>
      <PanelHeader
        titleId={titleId}
        title="Inventory position"
        description={
          hasStoreBreakdown
            ? "Current stock by supermarket"
            : "Current stock across active products"
        }
        action={<PanelLink href="/stock">Open inventory</PanelLink>}
      />

      {hasStoreBreakdown ? (
        <StoreInventoryTable stores={stores ?? []} combined={inventory} />
      ) : (
        <>
          <div className="px-4 py-4 sm:px-5">
            <p className="text-xs text-muted">Stock value at cost</p>
            <p
              className="mt-1.5 font-display text-2xl font-semibold tracking-tight tabular-nums text-foreground"
              title={formatMoney(inventory.stockValue)}
            >
              {formatMoneyAdaptive(inventory.stockValue)}
            </p>
          </div>

          <dl className="divide-y divide-border/70 border-t border-border/70">
            <InventoryRow
              label="Active products"
              value={formatCount(inventory.activeProducts)}
            />
            <InventoryRow
              label="Units on hand"
              value={formatCount(inventory.totalUnits)}
            />
            <InventoryRow
              label="Low stock"
              value={formatCount(inventory.lowStockCount)}
              tone={inventory.lowStockCount > 0 ? "warning" : undefined}
            />
            <InventoryRow
              label="Out of stock"
              value={formatCount(inventory.outOfStockCount)}
              tone={inventory.outOfStockCount > 0 ? "danger" : undefined}
            />
          </dl>

          <p className="border-t border-border/70 px-4 py-2.5 text-[11px] text-muted sm:px-5">
            Low stock means {LOW_STOCK_THRESHOLD} units or fewer. Stock value
            uses the product cost price.
          </p>
        </>
      )}
    </Panel>
  );
}
