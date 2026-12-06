import { useId } from "react";
import type {
  DashboardStockMovement,
  DashboardSupermarketBreakdown,
} from "@/types/api";
import {
  formatCount,
  formatRelativeDateTime,
  stockMovementLabel,
} from "@/lib/format";
import { useNow } from "@/hooks/useNow";
import { Panel, PanelEmpty, PanelHeader, PanelLink } from "./panel";

function MovementList({
  movements,
  now,
}: {
  movements: DashboardStockMovement[];
  now: Date;
}) {
  return (
    <ul className="divide-y divide-border/70">
      {movements.map((movement) => {
        const incoming = movement.type === "IN";
        return (
          <li
            key={movement.id}
            className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
          >
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-foreground sm:text-sm">
                {movement.product}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-muted">
                {stockMovementLabel(movement.type)} ·{" "}
                {formatRelativeDateTime(movement.date, now)}
              </p>
            </div>
            <p
              className={
                incoming
                  ? "shrink-0 text-sm font-semibold tabular-nums text-success"
                  : "shrink-0 text-sm font-semibold tabular-nums text-foreground"
              }
            >
              {incoming ? "+" : "−"}
              {formatCount(movement.quantity)}
              <span className="ml-1 text-[11px] font-normal text-muted">
                units
              </span>
            </p>
          </li>
        );
      })}
    </ul>
  );
}

export function StockActivity({
  movements,
  stores,
}: {
  movements: DashboardStockMovement[];
  stores?: DashboardSupermarketBreakdown[];
}) {
  const titleId = useId();
  const now = useNow(60_000);
  const hasStoreBreakdown = Boolean(stores && stores.length > 0);
  const totalMovements = hasStoreBreakdown
    ? (stores ?? []).reduce(
        (sum, store) => sum + store.stockMovements.length,
        0,
      )
    : movements.length;

  return (
    <Panel aria-labelledby={titleId}>
      <PanelHeader
        titleId={titleId}
        title="Stock activity"
        description={
          hasStoreBreakdown
            ? "Latest inventory movements by supermarket"
            : "Latest inventory movements"
        }
        action={<PanelLink href="/stock/movements">Full log</PanelLink>}
      />

      {totalMovements === 0 ? (
        <PanelEmpty
          title="No stock movements yet"
          description="Receipts and stock issues will appear here."
        />
      ) : hasStoreBreakdown ? (
        <div className="divide-y divide-border/70">
          {(stores ?? []).map((store) => (
            <div key={store.id}>
              <div className="flex items-center justify-between gap-3 bg-white/[0.025] px-4 py-2 sm:px-5">
                <p className="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                  {store.name}
                </p>
                <p className="shrink-0 text-[11px] tabular-nums text-muted">
                  {formatCount(store.stockMovements.length)} recent
                </p>
              </div>
              {store.stockMovements.length === 0 ? (
                <p className="px-4 py-3 text-xs text-muted sm:px-5">
                  No stock movements recorded.
                </p>
              ) : (
                <MovementList movements={store.stockMovements} now={now} />
              )}
            </div>
          ))}
        </div>
      ) : (
        <MovementList movements={movements} now={now} />
      )}
    </Panel>
  );
}
