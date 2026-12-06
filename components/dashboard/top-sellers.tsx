import { useId } from "react";
import Link from "next/link";
import type {
  DashboardSupermarketBreakdown,
  DashboardTopSeller,
} from "@/types/api";
import {
  formatCount,
  formatMoney,
  formatMoneyAdaptive,
} from "@/lib/format";
import { Panel, PanelEmpty, PanelHeader, PanelLink } from "./panel";

function SellerList({ sellers }: { sellers: DashboardTopSeller[] }) {
  const maxQuantity = Math.max(1, sellers[0]?.quantity ?? 1);

  return (
    <ol className="divide-y divide-border/70">
      {sellers.map((seller, index) => (
        <li
          key={seller.productId}
          className="flex items-center gap-3 px-4 py-3 sm:px-5"
        >
          <span className="w-5 shrink-0 text-[11px] font-medium tabular-nums text-muted">
            {String(index + 1).padStart(2, "0")}
          </span>

          <div className="min-w-0 flex-1">
            <Link
              href={`/products/${seller.productId}`}
              className="block truncate text-[13px] font-medium text-foreground hover:text-primary sm:text-sm"
            >
              {seller.name}
            </Link>
            <div
              className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-muted"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full bg-primary"
                style={{
                  width: `${Math.max(
                    2,
                    (seller.quantity / maxQuantity) * 100,
                  )}%`,
                }}
              />
            </div>
          </div>

          <div className="shrink-0 text-right">
            <p className="text-sm font-semibold tabular-nums text-foreground">
              {formatCount(seller.quantity)}
              <span className="ml-1 text-[11px] font-normal text-muted">
                sold
              </span>
            </p>
            <p
              className="mt-0.5 text-[11px] tabular-nums text-muted"
              title={formatMoney(seller.revenue)}
            >
              {formatMoneyAdaptive(seller.revenue)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function TopSellers({
  sellers,
  rangeLabel,
  stores,
}: {
  sellers: DashboardTopSeller[];
  rangeLabel: string;
  stores?: DashboardSupermarketBreakdown[];
}) {
  const titleId = useId();
  const hasStoreBreakdown = Boolean(stores && stores.length > 0);
  const totalSellers = hasStoreBreakdown
    ? (stores ?? []).reduce(
        (sum, store) => sum + store.topSellers.length,
        0,
      )
    : sellers.length;

  return (
    <Panel aria-labelledby={titleId}>
      <PanelHeader
        titleId={titleId}
        title="Popular Products"
        description={
          hasStoreBreakdown
            ? `Top-selling items by supermarket · ${rangeLabel}`
            : `Top-selling items · ${rangeLabel}`
        }
        action={<PanelLink href="/products">View More</PanelLink>}
      />

      {totalSellers === 0 ? (
        <PanelEmpty
          title="No products sold in this period"
          description="Top sellers appear after confirmed sales are recorded."
        />
      ) : hasStoreBreakdown ? (
        <div className="divide-y divide-border/70">
          {(stores ?? []).map((store) => {
            const storeUnits = store.topSellers.reduce(
              (sum, seller) => sum + seller.quantity,
              0,
            );
            return (
              <div key={store.id}>
                <div className="flex items-center justify-between gap-3 bg-white/[0.025] px-4 py-2 sm:px-5">
                  <p className="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                    {store.name}
                  </p>
                  <p className="shrink-0 text-[11px] tabular-nums text-muted">
                    {formatCount(storeUnits)} sold
                  </p>
                </div>
                {store.topSellers.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-muted sm:px-5">
                    No confirmed sales in this period.
                  </p>
                ) : (
                  <SellerList sellers={store.topSellers} />
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <SellerList sellers={sellers} />
      )}
    </Panel>
  );
}
