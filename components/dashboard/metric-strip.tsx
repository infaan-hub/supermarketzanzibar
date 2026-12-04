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
  orders: "#38BDF8",
  average: "#A78BFA",
  healthy: "#4CAF50",
  low: "#F59E0B",
  out: "#EF4444",
  pending: "#F59E0B",
  settled: "#4CAF50",
};

function percentOf(part: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(1, part / total)) : 0;
}

function changeLabel(
  delta: DashboardMetricDelta,
  formatChange: (value: number) => string,
): string {
  const sign = delta.change >= 0 ? "+" : "−";
  const absoluteChange = Math.abs(delta.change);

  if (delta.direction === "new") {
    return `${sign}${formatChange(absoluteChange)} (new)`;
  }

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

function LiveBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.06] bg-white/[0.03] px-2 py-1 text-[9px] font-bold uppercase tracking-[0.16em] text-[#4CAF50]">
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#4CAF50] opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#4CAF50]" />
      </span>
      Live
    </span>
  );
}

function DeltaPill({
  delta,
  formatChange,
}: {
  delta: DashboardMetricDelta;
  formatChange: (value: number) => string;
}) {
  const flat = delta.direction === "flat";
  const positive = delta.direction === "up" || delta.direction === "new";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold tabular-nums",
        flat
          ? "bg-white/[0.06] text-muted"
          : positive
            ? "bg-[#4CAF50]/15 text-[#4CAF50]"
            : "bg-[#e53935]/15 text-[#ff8a80]",
      )}
    >
      {flat ? (
        <MinusIcon className="h-3 w-3" />
      ) : positive ? (
        <TrendUpIcon className="h-3 w-3" />
      ) : (
        <TrendDownIcon className="h-3 w-3" />
      )}
      {flat ? "No change" : changeLabel(delta, formatChange)}
    </span>
  );
}

function KpiCard({
  label,
  value,
  title,
  accent,
  delta,
  deltaFormat,
  chart,
  footer,
}: {
  label: string;
  value: React.ReactNode;
  title?: string;
  accent: string;
  delta?: DashboardMetricDelta;
  deltaFormat?: (value: number) => string;
  chart: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <div className="group relative flex h-full min-h-[196px] flex-col overflow-hidden rounded-[22px] border border-white/[0.07] bg-[#2a2a2e] p-4 shadow-card transition-colors hover:border-white/[0.14]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 -right-12 h-36 w-36 rounded-full opacity-[0.10] blur-2xl transition-opacity duration-500 group-hover:opacity-[0.18]"
        style={{ backgroundColor: accent }}
      />

      <div className="relative flex items-center justify-between gap-2">
        <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
          {label}
        </dt>
        <LiveBadge />
      </div>

      <dd className="relative mt-2 flex flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="font-display text-[22px] font-bold leading-none tracking-tight text-white tabular-nums"
            title={title}
          >
            {value}
          </span>
          {delta ? (
            <DeltaPill delta={delta} formatChange={deltaFormat ?? formatCount} />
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
        <span className="font-display text-sm font-bold leading-none text-white tabular-nums">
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
          accent={COLORS.sales}
          value={
            <>
              {formatMoneyAdaptive(metrics.revenue.current)}
              <span className="sr-only">
                {" "}
                ({formatMoney(metrics.revenue.current)})
              </span>
            </>
          }
          title={formatMoney(metrics.revenue.current)}
          delta={metrics.revenue}
          deltaFormat={formatMoney}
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
          accent={COLORS.orders}
          value={formatCount(metrics.orders.current)}
          delta={metrics.orders}
          deltaFormat={formatCount}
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
          accent={COLORS.average}
          value={
            <>
              {formatMoneyAdaptive(metrics.averageOrderValue.current)}
              <span className="sr-only">
                {" "}
                ({formatMoney(metrics.averageOrderValue.current)})
              </span>
            </>
          }
          title={formatMoney(metrics.averageOrderValue.current)}
          delta={metrics.averageOrderValue}
          deltaFormat={formatMoney}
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
          accent={COLORS.low}
          value={formatCount(inventory.lowStockCount)}
          chart={
            <DonutBody
              segments={stockSegments}
              total={stockTotal}
              centerValue={formatPercent(
                percentOf(inventory.lowStockCount, inventory.activeProducts),
                0,
              )}
              centerLabel="affected"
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
          accent={COLORS.pending}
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
          accent={COLORS.healthy}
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
