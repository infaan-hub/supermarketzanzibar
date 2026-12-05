import type {
  DashboardMetricDelta,
  DashboardOverview,
  DashboardTrend,
} from "@/types/api";
import {
  formatCount,
  formatMoney,
  formatMoneyAdaptive,
  formatPercent,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { MinusIcon, TrendDownIcon, TrendUpIcon } from "./icons";
import {
  ChartLegend,
  DonutChart,
  MiniBars,
  Sparkline,
  StackedBar,
  type MiniChartSegment,
} from "./mini-charts";

const COLORS = {
  sales: "#4CAF50",
  orders: "#4CAF50",
  average: "#4CAF50",
  healthy: "#4CAF50",
  low: "#F59E0B",
  out: "#EF4444",
  pending: "#F59E0B",
  settled: "#4CAF50",
};

function percentOf(part: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(1, part / total)) : 0;
}

function changeLabel(delta: DashboardMetricDelta): string {
  if (delta.direction === "new") {
    return "New";
  }

  const sign = delta.change >= 0 ? "+" : "−";
  const absolutePercent = Math.abs(delta.changePercent ?? 0);
  if (absolutePercent > 999 && delta.previous > 0) {
    const multiple = Math.abs(delta.current / delta.previous);
    return `${sign}${multiple.toFixed(1)}×`;
  }

  return `${sign}${formatPercent(absolutePercent / 100, 1)}`;
}

function granularityLabel(granularity: DashboardTrend["granularity"]): string {
  if (granularity === "hour") return "hourly";
  if (granularity === "month") return "monthly";
  return "daily";
}

function DeltaPill({ delta }: { delta: DashboardMetricDelta }) {
  const flat = delta.direction === "flat";
  const positive = delta.direction === "up" || delta.direction === "new";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums",
        flat
          ? "bg-white/[0.06] text-muted"
          : positive
            ? "bg-[#4CAF50]/10 text-[#7ed784]"
            : "bg-[#e53935]/10 text-[#ff8a80]",
      )}
    >
      {flat ? (
        <MinusIcon className="h-3 w-3" />
      ) : positive ? (
        <TrendUpIcon className="h-3 w-3" />
      ) : (
        <TrendDownIcon className="h-3 w-3" />
      )}
      {flat ? "No change" : changeLabel(delta)}
    </span>
  );
}

function KpiCard({
  label,
  value,
  title,
  delta,
  chart,
  footer,
}: {
  label: string;
  value: React.ReactNode;
  title?: string;
  delta?: DashboardMetricDelta;
  chart: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <div className="flex h-full flex-col rounded-2xl border border-white/[0.07] bg-[#2a2a2e] p-4">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
        {label}
      </dt>

      <dd className="mt-2 flex flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="font-display text-2xl font-semibold leading-none tracking-tight text-white tabular-nums"
            title={title}
          >
            {value}
          </span>
          {delta ? (
            <DeltaPill delta={delta} />
          ) : null}
        </div>

        <div className="mt-3 flex-1">{chart}</div>

        <div className="mt-2.5 text-[11px] text-muted">{footer}</div>
      </dd>
    </div>
  );
}

function DonutBody({
  segments,
  total,
  centerValue,
  centerLabel,
  ariaLabel,
  legend = true,
}: {
  segments: MiniChartSegment[];
  total?: number;
  centerValue: React.ReactNode;
  centerLabel: string;
  ariaLabel: string;
  legend?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <DonutChart
        segments={segments}
        total={total}
        size={78}
        thickness={8}
        label={ariaLabel}
      >
        <span className="font-display text-sm font-semibold leading-none text-white tabular-nums">
          {centerValue}
        </span>
        <span className="mt-1 text-[8px] font-semibold uppercase tracking-wider text-muted">
          {centerLabel}
        </span>
      </DonutChart>
      {legend ? (
        <ChartLegend
          segments={segments}
          total={total}
          className="min-w-0 flex-1"
        />
      ) : null}
    </div>
  );
}

export function MetricStrip({ data }: { data: DashboardOverview }) {
  const { metrics, inventory, pendingPayments, range, trend, paymentMethods } =
    data;

  const points = trend.points;
  const revenueSeries = points.map((point) => point.revenue);
  const orderSeries = points.map((point) => point.orders);
  const averageOrderSeries = points.map((point) =>
    point.orders > 0 ? point.revenue / point.orders : 0,
  );

  const lowOnly = Math.max(
    0,
    inventory.lowStockCount - inventory.outOfStockCount,
  );
  const healthyProducts = Math.max(
    0,
    inventory.activeProducts - inventory.lowStockCount,
  );
  const stockSegments: MiniChartSegment[] = [
    { label: "Healthy", value: healthyProducts, color: COLORS.healthy },
    { label: "Low", value: lowOnly, color: COLORS.low },
    { label: "Out", value: inventory.outOfStockCount, color: COLORS.out },
  ];
  const stockTotal = Math.max(
    inventory.activeProducts,
    healthyProducts + lowOnly + inventory.outOfStockCount,
  );

  const confirmedOrders = paymentMethods.reduce(
    (sum, method) => sum + method.orders,
    0,
  );
  const paymentSegments: MiniChartSegment[] = [
    { label: "Confirmed", value: confirmedOrders, color: COLORS.settled },
    { label: "Pending", value: pendingPayments.count, color: COLORS.pending },
  ];

  const trendLabel = `${range.label} · ${granularityLabel(trend.granularity)}`;

  return (
    <section aria-label="Key metrics">
      <dl className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard
          label="Net sales"
                    value={formatMoneyAdaptive(metrics.revenue.current)}
          title={formatMoney(metrics.revenue.current)}
          delta={metrics.revenue}
          chart={
            <Sparkline
              values={revenueSeries}
              color={COLORS.sales}
              label={`Revenue trend for ${trendLabel}: ${formatMoney(
                metrics.revenue.current,
              )} in ${formatCount(metrics.orders.current)} confirmed orders.`}
            />
          }
          footer={range.comparisonLabel}
        />

        <KpiCard
          label="Orders"
                    value={formatCount(metrics.orders.current)}
          delta={metrics.orders}
          chart={
            <MiniBars
              values={orderSeries}
              color={COLORS.orders}
              label={`Orders by ${granularityLabel(
                trend.granularity,
              )} for ${range.label}.`}
            />
          }
          footer={range.comparisonLabel}
        />

        <KpiCard
          label="Average order"
                    value={formatMoneyAdaptive(metrics.averageOrderValue.current)}
          title={formatMoney(metrics.averageOrderValue.current)}
          delta={metrics.averageOrderValue}
          chart={
            <Sparkline
              values={averageOrderSeries}
              color={COLORS.average}
              variant="line"
              label={`Average order value by ${granularityLabel(
                trend.granularity,
              )} for ${range.label}.`}
            />
          }
          footer={range.comparisonLabel}
        />

        <KpiCard
          label="Low stock"
                    value={formatCount(inventory.lowStockCount)}
          chart={
            <DonutBody
              segments={stockSegments}
              total={stockTotal}
              centerValue={formatPercent(
                percentOf(inventory.lowStockCount, inventory.activeProducts),
                0,
              )}
              centerLabel="low stock"
              ariaLabel={`Stock health: ${formatCount(
                healthyProducts,
              )} healthy, ${formatCount(lowOnly)} low stock, ${formatCount(
                inventory.outOfStockCount,
              )} out of stock.`}
            />
          }
          footer={
            inventory.outOfStockCount > 0 ? (
              <span className="font-medium text-[#F59E0B]">
                {formatCount(inventory.outOfStockCount)} out of stock
              </span>
            ) : (
              <span>All items stocked</span>
            )
          }
        />

        <KpiCard
          label="Pending payments"
                    value={formatCount(pendingPayments.count)}
          chart={
            <DonutBody
              segments={paymentSegments}
              centerValue={formatPercent(
                percentOf(
                  pendingPayments.count,
                  pendingPayments.count + confirmedOrders,
                ),
                0,
              )}
              centerLabel="pending"
              ariaLabel={`Pending payments: ${formatCount(
                pendingPayments.count,
              )} pending and ${formatCount(confirmedOrders)} confirmed orders.`}
            />
          }
          footer={
            pendingPayments.count > 0 ? (
              <span
                className="font-medium text-[#F59E0B]"
                title={formatMoney(pendingPayments.amount)}
              >
                {formatMoneyAdaptive(pendingPayments.amount)} awaiting
              </span>
            ) : (
              <span>None outstanding</span>
            )
          }
        />

        <KpiCard
          label="Active products"
                    value={formatCount(inventory.activeProducts)}
          chart={
            <div className="space-y-2.5">
              <StackedBar
                segments={stockSegments}
                total={stockTotal}
                label={`Active product health: ${formatCount(
                  healthyProducts,
                )} healthy, ${formatCount(lowOnly)} low stock, ${formatCount(
                  inventory.outOfStockCount,
                )} out of stock.`}
              />
              <ChartLegend segments={stockSegments} total={stockTotal} />
            </div>
          }
          footer={
            <span>{formatCount(inventory.totalUnits)} units on hand</span>
          }
        />
      </dl>
    </section>
  );
}
