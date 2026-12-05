"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowRightIcon } from "@/components/ui/icons";
import { useAuth } from "@/components/auth/auth-provider";
import { canAccessPath, normalizeRole, portalHref } from "@/lib/auth/roles";
import { formatCount, formatPercent } from "@/lib/format";
import type { DashboardOverview } from "@/types/api";
import { DonutChart, type MiniChartSegment } from "./mini-charts";
import { Panel, PanelHeader, PanelLink } from "./panel";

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

function OperationChartTile({
  label,
  value,
  valueTone,
  segments,
  total,
  centerValue,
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
  centerValue: string;
  ariaLabel: string;
  footer: React.ReactNode;
  action?: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <div className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#242429] p-3.5 transition-colors hover:border-white/[0.14]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 -right-10 h-28 w-28 rounded-full opacity-[0.10] blur-2xl transition-opacity duration-500 group-hover:opacity-[0.18]"
        style={{ backgroundColor: segments[0]?.color ?? COLORS.storeFloor }}
      />

      <div className="relative flex items-start justify-between gap-3">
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

        <DonutChart
          segments={segments}
          total={total}
          size={62}
          thickness={7}
          label={ariaLabel}
        >
          <span className="text-[11px] font-bold tabular-nums text-white">
            {centerValue}
          </span>
        </DonutChart>
      </div>

      <div className="relative mt-auto flex flex-wrap items-end justify-between gap-2 pt-3">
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
  const departments = operations?.departmentPerformance ?? [];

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
    <section className="space-y-4">
      <Panel>
        <PanelHeader
          title="Store & warehouse operations"
          description="Batch expiry, replenishment, and 3D floor overview"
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
          <OperationChartTile
            label="Expiring in 14 days"
            value={formatCount(expiringSoon)}
            valueTone={expiringSoon > 0 ? "text-[#F59E0B]" : "text-white"}
            segments={expiringSegments}
            total={activeBatches}
            centerValue={formatPercent(percentOf(expiringSoon, activeBatches), 0)}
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

          <OperationChartTile
            label="Expired active batches"
            value={formatCount(expired)}
            valueTone={expired > 0 ? "text-[#EF4444]" : "text-white"}
            segments={expiredSegments}
            total={activeBatches}
            centerValue={formatPercent(percentOf(expired, activeBatches), 0)}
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

          <OperationChartTile
            label="Open purchase orders"
            value={formatCount(pendingPOs)}
            segments={purchaseSegments}
            total={totalPOs}
            centerValue={formatPercent(percentOf(pendingPOs, totalPOs), 0)}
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

          <OperationChartTile
            label="Warehouse reserve"
            value={formatCount(whUnits)}
            segments={warehouseSegments}
            total={totalUnits}
            centerValue={formatPercent(percentOf(whUnits, totalUnits), 0)}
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

      {departments.length > 0 && (
        <Panel>
          <PanelHeader
            title="Department stock"
            description="Click a department to inspect its aisles in 3D"
            action={<PanelLink href="/departments">All departments</PanelLink>}
          />
          <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
            {departments.map((dept) => (
              <Link
                key={dept.id}
                href={href(`/digital-twin?dept=${encodeURIComponent(dept.code)}`)}
                className="rounded-md border border-border bg-white p-3 transition-colors hover:border-border-hover hover:bg-surface-subtle"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-medium text-muted">
                    {dept.code}
                  </span>
                  {dept.outOfStockCount > 0 ? (
                    <Badge variant="danger">{dept.outOfStockCount} out</Badge>
                  ) : dept.lowStockCount > 0 ? (
                    <Badge variant="warning">{dept.lowStockCount} low</Badge>
                  ) : (
                    <Badge variant="success">OK</Badge>
                  )}
                </div>
                <p className="mt-1.5 truncate text-xs font-semibold text-foreground">
                  {dept.name}
                </p>
                <p className="mt-0.5 text-[11px] text-muted tabular-nums">
                  {dept.totalUnits} units · {dept.productCount} SKUs
                </p>
              </Link>
            ))}
          </div>
        </Panel>
      )}
    </section>
  );
}
