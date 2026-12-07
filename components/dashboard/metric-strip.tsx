import type {
  DashboardInventory,
  DashboardMetricDelta,
  DashboardMetrics,
  DashboardOverview,
  DashboardRangeSummary,
  DashboardTrend,
} from "@/types/api";
import {
  formatCount,
  formatMoney,
  formatMoneyAdaptive,
  formatPercent,
} from "@/lib/format";
import { dashboardStoreColor } from "@/lib/dashboard-colors";
import { cn } from "@/lib/utils";
import { SupermarketLogoIcon } from "@/components/ui/icons";
import { MinusIcon, TrendDownIcon, TrendUpIcon } from "./icons";
import {
  ChartLegend,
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
};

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
    <div className="flex h-full flex-col rounded-2xl border border-white/[0.07] bg-[#2a2a2e] p-3 sm:p-4">
      <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
        {label}
      </dt>

      <dd className="mt-2 flex flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="font-display text-lg font-semibold leading-none tracking-tight text-white tabular-nums sm:text-2xl"
            title={title}
          >
            {value}
          </span>
          {delta ? <DeltaPill delta={delta} /> : null}
        </div>

        <div className="mt-2 flex-1 sm:mt-3">{chart}</div>

        <div className="mt-2 text-[10px] leading-snug text-muted sm:mt-2.5 sm:text-[11px]">{footer}</div>
      </dd>
    </div>
  );
}

function MetricCards({
  metrics,
  inventory,
  trend,
  range,
  scopeLabel,
}: {
  metrics: DashboardMetrics;
  inventory: DashboardInventory;
  trend: DashboardTrend;
  range: DashboardRangeSummary;
  scopeLabel?: string;
}) {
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

  const trendLabel = `${range.label} · ${granularityLabel(trend.granularity)}`;
  const scopedPrefix = scopeLabel ? `${scopeLabel}: ` : "";

  return (
    <dl className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
      <KpiCard
        label="Net sales"
        value={formatMoneyAdaptive(metrics.revenue.current)}
        title={formatMoney(metrics.revenue.current)}
        delta={metrics.revenue}
        chart={
          <Sparkline
            values={revenueSeries}
            color={COLORS.sales}
            label={`${scopedPrefix}revenue trend for ${trendLabel}: ${formatMoney(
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
            label={`${scopedPrefix}orders by ${granularityLabel(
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
            label={`${scopedPrefix}average order value by ${granularityLabel(
              trend.granularity,
            )} for ${range.label}.`}
          />
        }
        footer={range.comparisonLabel}
      />

      <KpiCard
        label="Active products"
        value={formatCount(inventory.activeProducts)}
        chart={
          <div className="space-y-2.5">
            <StackedBar
              segments={stockSegments}
              total={stockTotal}
              label={`${scopedPrefix}active product health: ${formatCount(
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
  );
}

export function MetricStrip({ data }: { data: DashboardOverview }) {
  const stores = data.supermarkets ?? [];

  if (stores.length > 0) {
    return (
      <section
        aria-label="Key metrics by supermarket"
        className="space-y-4 sm:space-y-5"
      >
        <div className="flex flex-col gap-2 border-b border-border/70 pb-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              All supermarkets
            </p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-sm text-muted">
              <span
                className="font-display text-lg font-semibold tabular-nums text-white"
                title={formatMoney(data.metrics.revenue.current)}
              >
                {formatMoneyAdaptive(data.metrics.revenue.current)}
              </span>
              <span>net sales</span>
              <DeltaPill delta={data.metrics.revenue} />
              <span aria-hidden="true" className="px-1 text-white/30">
                ·
              </span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatCount(data.metrics.orders.current)}
              </span>
              <span>orders</span>
              <span aria-hidden="true" className="px-1 text-white/30">
                ·
              </span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatMoneyAdaptive(data.metrics.averageOrderValue.current)}
              </span>
              <span>average order</span>
              <span aria-hidden="true" className="px-1 text-white/30">
                ·
              </span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatCount(data.inventory.activeProducts)}
              </span>
              <span>active products</span>
            </p>
          </div>
          <p className="shrink-0 text-[11px] text-muted">
            {data.range.label} · per supermarket below
          </p>
        </div>

        {stores.map((store, index) => (
          <div key={store.id} className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-muted">
                  <SupermarketLogoIcon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-white">
                    {store.name}
                  </h2>
                  <p className="truncate text-[11px] text-muted">
                    {store.location || "Registered supermarket"}
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-white/[0.06] px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: dashboardStoreColor(index) }}
                  aria-hidden="true"
                />
                Supermarket
              </span>
            </div>

            <MetricCards
              metrics={store.metrics}
              inventory={store.inventory}
              trend={store.trend}
              range={data.range}
              scopeLabel={store.name}
            />
          </div>
        ))}
        <p className="text-[11px] leading-relaxed text-muted">
          Store figures use the supermarket assigned to the cashier who
          confirmed the order. Online orders without a cashier supermarket
          appear only in the all-supermarkets total.
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Key metrics">
      <MetricCards
        metrics={data.metrics}
        inventory={data.inventory}
        trend={data.trend}
        range={data.range}
      />
    </section>
  );
}
