"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowRightIcon } from "@/components/ui/icons";
import { useAuth } from "@/components/auth/auth-provider";
import { canAccessPath, normalizeRole, portalHref } from "@/lib/auth/roles";
import { formatCount, formatPercent } from "@/lib/format";
import type { DashboardOverview } from "@/types/api";
import type { MiniChartSegment } from "./mini-charts";
import { Panel, PanelHeader } from "./panel";

const COLORS = {
  expiring: "#F59E0B",
  expired: "#EF4444",
  purchase: "#38BDF8",
  warehouse: "#A78BFA",
  storeFloor: "#4CAF50",
};

function percentOf(part: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(1, part / total)) : 0;
}

function OperationGraphTile({
  label,
  value,
  valueTone,
  segments,
  total,
  shareValue,
  ariaLabel,
  footer,
  action,
  badge,
}: {
  label: string;
  value: string;
  valueTone?: string;
  segments: MiniChartSegment[];
  total: number;
  shareValue: string;
  ariaLabel: string;
  footer: React.ReactNode;
  action?: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <div className="flex h-full flex-col rounded-xl border border-border bg-[#242429] p-3.5">
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
          {label}
        </p>
        <p
          className={`mt-1.5 font-display text-2xl font-bold leading-none tabular-nums ${
            valueTone ?? "text-white"
          }`}
        >
          {value}
        </p>
      </div>

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] text-muted">
          <span>Share of total</span>
          <span className="font-semibold tabular-nums text-white">
            {shareValue}
          </span>
        </div>
        <div
          role="img"
          aria-label={ariaLabel}
          className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/10"
        >
          {segments.map((segment) => {
            const width = percentOf(segment.value, total) * 100;
            return width > 0 ? (
              <span
                key={segment.label}
                aria-hidden="true"
                className="h-full"
                style={{ width: `${width}%`, backgroundColor: segment.color }}
              />
            ) : null;
          })}
        </div>
      </div>

      <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-3">
        <div className="min-w-0 text-[10px] leading-relaxed text-muted">
          {footer}
        </div>
        {badge}
        {action}
      </div>
    </div>
  );
}

export function DigitalTwinOperations({
  operations,
  inventory,
}: {
  operations?: DashboardOverview["operations"];
  inventory?: DashboardOverview["inventory"];
}) {
  const { user } = useAuth();
  const href = (path: string) => portalHref(user?.role, path);
  const canOpen = (path: string) => {
    // Manager portal no longer has purchase orders / goods received pages.
    if (
      normalizeRole(user?.role) === "manager" &&
      (path === "/purchase-orders" || path === "/goods-received")
    ) {
      return false;
    }
    return canAccessPath(user?.role, path);
  };

  const expiringSoon = operations?.expiringSoonCount ?? 0;
  const expired = operations?.expiredCount ?? 0;
  const pendingPOs = operations?.pendingPurchaseOrdersCount ?? 0;
  const whUnits = operations?.warehouseUnitsTotal ?? 0;

  const activeBatches = Math.max(
    operations?.activeBatchesCount ?? 0,
    expiringSoon + expired,
  );
  const totalPOs = Math.max(
    operations?.totalPurchaseOrdersCount ?? 0,
    pendingPOs,
  );
  const totalUnits = Math.max(inventory?.totalUnits ?? 0, whUnits);
  const storeFloorUnits = Math.max(0, totalUnits - whUnits);

  const expiringSegments: MiniChartSegment[] = [
    { label: "Expiring", value: expiringSoon, color: COLORS.expiring },
  ];
  const expiredSegments: MiniChartSegment[] = [
    { label: "Expired", value: expired, color: COLORS.expired },
  ];
  const purchaseSegments: MiniChartSegment[] = [
    { label: "Open", value: pendingPOs, color: COLORS.purchase },
  ];
  const warehouseSegments: MiniChartSegment[] = [
    { label: "Warehouse", value: whUnits, color: COLORS.warehouse },
    { label: "Store floor", value: storeFloorUnits, color: COLORS.storeFloor },
  ];

  return (
    <Panel>
      <PanelHeader
        title="Store & warehouse operations"
        description="Expiry, purchase orders, and warehouse stock"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={href("/digital-twin")}>
              <Button size="sm">3D Store</Button>
            </Link>
            {canOpen("/warehouse") && (
              <Link href={href("/warehouse")}>
                <Button size="sm" variant="secondary">
                  Warehouse
                </Button>
              </Link>
            )}
            {canOpen("/purchase-orders") && (
              <Link href={href("/purchase-orders")}>
                <Button size="sm" variant="secondary">
                  Purchase Orders
                </Button>
              </Link>
            )}
          </div>
        }
      />

      <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <OperationGraphTile
          label="Expiring in 14 days"
          value={formatCount(expiringSoon)}
          valueTone={expiringSoon > 0 ? "text-[#F59E0B]" : "text-white"}
          segments={expiringSegments}
          total={activeBatches}
          shareValue={formatPercent(percentOf(expiringSoon, activeBatches), 0)}
          ariaLabel={`Expiring in 14 days: ${formatCount(
            expiringSoon,
          )} of ${formatCount(activeBatches)} active batches.`}
          footer={
            <>
              {formatCount(activeBatches)} active batches
              <br />
              in the 14-day window
            </>
          }
          action={
            canOpen("/stock") ? (
              <Link
                href={href("/stock")}
                className="whitespace-nowrap text-[10px] font-semibold text-[#4CAF50] transition-colors hover:text-white"
              >
                Review batches <ArrowRightIcon className="h-3 w-3" />
              </Link>
            ) : null
          }
        />

        <OperationGraphTile
          label="Expired active batches"
          value={formatCount(expired)}
          valueTone={expired > 0 ? "text-[#EF4444]" : "text-white"}
          segments={expiredSegments}
          total={activeBatches}
          shareValue={formatPercent(percentOf(expired, activeBatches), 0)}
          ariaLabel={`Expired active batches: ${formatCount(
            expired,
          )} of ${formatCount(activeBatches)} active batches.`}
          footer={
            <>
              {formatCount(activeBatches)} active batches
              <br />
              currently tracked
            </>
          }
          badge={
            <Badge variant={expired > 0 ? "danger" : "success"}>
              {expired > 0 ? "Action needed" : "Clear"}
            </Badge>
          }
        />

        <OperationGraphTile
          label="Open purchase orders"
          value={formatCount(pendingPOs)}
          segments={purchaseSegments}
          total={totalPOs}
          shareValue={formatPercent(percentOf(pendingPOs, totalPOs), 0)}
          ariaLabel={`Open purchase orders: ${formatCount(
            pendingPOs,
          )} of ${formatCount(totalPOs)} purchase orders.`}
          footer={
            <>
              {formatCount(totalPOs)} purchase orders
              <br />
              in total
            </>
          }
          action={
            canOpen("/goods-received") ? (
              <Link
                href={href("/goods-received")}
                className="whitespace-nowrap text-[10px] font-semibold text-[#4CAF50] transition-colors hover:text-white"
              >
                Receive stock <ArrowRightIcon className="h-3 w-3" />
              </Link>
            ) : null
          }
        />

        <OperationGraphTile
          label="Warehouse reserve"
          value={formatCount(whUnits)}
          segments={warehouseSegments}
          total={totalUnits}
          shareValue={formatPercent(percentOf(whUnits, totalUnits), 0)}
          ariaLabel={`Warehouse reserve: ${formatCount(
            whUnits,
          )} of ${formatCount(totalUnits)} total units.`}
          footer={
            <>
              {formatCount(whUnits)} of {formatCount(totalUnits)} units
              <br />
              held in reserve
            </>
          }
          action={
            canOpen("/warehouse") ? (
              <Link
                href={href("/warehouse")}
                className="whitespace-nowrap text-[10px] font-semibold text-[#4CAF50] transition-colors hover:text-white"
              >
                Inspect racks <ArrowRightIcon className="h-3 w-3" />
              </Link>
            ) : null
          }
        />
      </div>
    </Panel>
  );
}
