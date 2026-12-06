"use client";

import { useEffect, useId, useState } from "react";
import type {
  DashboardRangeSummary,
  DashboardSupermarketBreakdown,
  DashboardTrend,
  DashboardTrendPoint,
} from "@/types/api";
import {
  formatCompactNumber,
  formatCount,
  formatMoney,
} from "@/lib/format";
import { dashboardStoreColor } from "@/lib/dashboard-colors";
import { useElementWidth } from "@/hooks/useElementWidth";
import { Panel, PanelEmpty, PanelHeader, PanelLink } from "./panel";

const CHART_HEIGHT = 244;
const SERIES_COLOR = "#4CAF50";

interface ChartSeries {
  id: string;
  name: string;
  color: string;
  points: DashboardTrendPoint[];
}

function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0];

  const roughStep = max / 4;
  const exponent = Math.floor(Math.log10(roughStep));
  const fraction = roughStep / 10 ** exponent;
  const niceFraction =
    fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  const step = Math.max(1, niceFraction * 10 ** exponent);

  let top = Math.ceil(max / step) * step;
  // Keep the highest tick above the highest data point so the line never
  // touches the top edge of the plot.
  if (top <= max) top += step;

  const ticks: number[] = [];
  for (let value = 0; value <= top + step * 1e-9; value += step) {
    ticks.push(Math.round(value * 100) / 100);
  }
  return ticks;
}

function labelIndexes(count: number, width: number): number[] {
  const maxLabels = width < 480 ? 4 : 6;
  if (count <= maxLabels) {
    return Array.from({ length: count }, (_, index) => index);
  }

  const step = Math.ceil((count - 1) / (maxLabels - 1));
  const indexes: number[] = [];
  for (let index = 0; index < count; index += step) {
    indexes.push(index);
  }
  const last = count - 1;
  if (indexes[indexes.length - 1] !== last) {
    indexes.push(last);
  }
  return indexes;
}

function granularityLabel(granularity: DashboardTrend["granularity"]): string {
  if (granularity === "hour") return "hourly";
  if (granularity === "month") return "monthly";
  return "daily";
}

function alignPoints(
  base: DashboardTrendPoint[],
  points: DashboardTrendPoint[],
): DashboardTrendPoint[] {
  if (base.length === 0) return points;
  const byBucket = new Map(points.map((point) => [point.bucket, point]));
  return base.map((point) => {
    const found = byBucket.get(point.bucket);
    return found
      ? { ...point, revenue: found.revenue, orders: found.orders }
      : { ...point, revenue: 0, orders: 0 };
  });
}

function buildSeries(
  trend: DashboardTrend,
  stores?: DashboardSupermarketBreakdown[],
): ChartSeries[] {
  if (stores && stores.length > 0) {
    return stores.map((store, index) => ({
      id: store.id,
      name: store.name,
      color: dashboardStoreColor(index),
      points: alignPoints(trend.points, store.trend.points),
    }));
  }

  return [
    {
      id: "all",
      name: "All sales",
      color: SERIES_COLOR,
      points: trend.points,
    },
  ];
}

function ChartPlot({
  series,
  range,
  granularity,
}: {
  series: ChartSeries[];
  range: DashboardRangeSummary;
  granularity: DashboardTrend["granularity"];
}) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const summaryId = useId();

  useEffect(() => {
    setActiveIndex(null);
  }, [series]);

  const basePoints = series[0]?.points ?? [];
  const height = CHART_HEIGHT;
  const compact = width > 0 && width < 420;
  const margin = {
    top: 24,
    right: 10,
    bottom: 28,
    left: compact ? 46 : 56,
  };
  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const innerHeight = height - margin.top - margin.bottom;
  const ticks = niceTicks(
    Math.max(0, ...series.flatMap((item) => item.points.map((point) => point.revenue))),
  );
  const topTick = ticks[ticks.length - 1] ?? 0;

  const xFor = (index: number) =>
    basePoints.length <= 1
      ? margin.left + innerWidth / 2
      : margin.left + (innerWidth * index) / (basePoints.length - 1);
  const yFor = (value: number) =>
    topTick === 0
      ? margin.top + innerHeight
      : margin.top + innerHeight - (value / topTick) * innerHeight;

  const baseline = margin.top + innerHeight;
  const paths = series.map((item) => {
    const linePath = item.points
      .map(
        (point, index) =>
          `${index === 0 ? "M" : "L"} ${xFor(index).toFixed(2)} ${yFor(
            point.revenue,
          ).toFixed(2)}`,
      )
      .join(" ");
    const areaPath =
      series.length === 1 && item.points.length > 1
        ? `${linePath} L ${xFor(item.points.length - 1).toFixed(2)} ${baseline.toFixed(
            2,
          )} L ${xFor(0).toFixed(2)} ${baseline.toFixed(2)} Z`
        : "";
    return { ...item, linePath, areaPath };
  });

  const totalOrders = series.reduce(
    (sum, item) =>
      sum + item.points.reduce((pointSum, point) => pointSum + point.orders, 0),
    0,
  );
  const totalRevenue = series.reduce(
    (sum, item) =>
      sum + item.points.reduce((pointSum, point) => pointSum + point.revenue, 0),
    0,
  );
  const active =
    activeIndex !== null && activeIndex < basePoints.length
      ? basePoints[activeIndex]
      : null;
  const activeX = activeIndex !== null ? xFor(activeIndex) : 0;
  const tooltipWidth = Math.max(0, Math.min(230, width - 16));
  const tooltipHalf = tooltipWidth / 2;
  const tooltipLeft = Math.min(
    Math.max(activeX, tooltipHalf),
    Math.max(tooltipHalf, width - tooltipHalf),
  );
  const labelWidth = compact ? 10 : 11;
  const activeSeries = active
    ? series.map((item) => ({
        ...item,
        point: item.points[activeIndex ?? 0],
      }))
    : [];
  const activeOrders = activeSeries.reduce(
    (sum, item) => sum + (item.point?.orders ?? 0),
    0,
  );

  return (
    <div ref={ref} className="relative">
      {width === 0 ? (
        <div
          className="h-[244px] w-full animate-pulse rounded-lg bg-surface-subtle/60"
          aria-hidden="true"
        />
      ) : (
        <figure className="relative m-0" aria-labelledby={summaryId}>
          <figcaption id={summaryId} className="sr-only">
            {series.length > 1
              ? `Revenue trend for ${range.label} by supermarket: ${series
                  .map(
                    (item) =>
                      `${item.name} ${formatMoney(
                        item.points.reduce(
                          (sum, point) => sum + point.revenue,
                          0,
                        ),
                      )}`,
                  )
                  .join("; ")}. ${formatCount(totalOrders)} confirmed ${
                  totalOrders === 1 ? "order" : "orders"
                } in total.`
              : `Revenue trend for ${range.label}: ${formatMoney(
                  totalRevenue,
                )} in ${formatCount(totalOrders)} confirmed ${
                  totalOrders === 1 ? "order" : "orders"
                }.`}
          </figcaption>

          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            className="block max-w-full"
            aria-hidden="true"
            onPointerMove={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              if (rect.width === 0 || innerWidth === 0) return;
              const pointerX =
                ((event.clientX - rect.left) / rect.width) * width;
              const ratio = (pointerX - margin.left) / innerWidth;
              const index = Math.round(ratio * (basePoints.length - 1));
              if (index >= 0 && index < basePoints.length) {
                setActiveIndex(index);
              }
            }}
            onPointerLeave={() => setActiveIndex(null)}
          >
            <text
              x={0}
              y={11}
              fontSize={10}
              fill="var(--color-muted)"
              aria-hidden="true"
            >
              TSh
            </text>

            {ticks.map((tick) => {
              const y = yFor(tick);
              return (
                <g key={tick}>
                  <line
                    x1={margin.left}
                    x2={width - margin.right}
                    y1={y}
                    y2={y}
                    stroke="var(--color-chart-grid)"
                    strokeWidth={1}
                  />
                  <text
                    x={margin.left - 8}
                    y={y + 3}
                    textAnchor="end"
                    fontSize={labelWidth}
                    fill="var(--color-muted)"
                    className="tabular-nums"
                  >
                    {formatCompactNumber(tick)}
                  </text>
                </g>
              );
            })}

            <line
              x1={margin.left}
              x2={width - margin.right}
              y1={baseline}
              y2={baseline}
              stroke="var(--color-border-hover)"
              strokeWidth={1.25}
            />

            {paths.map((item) => (
              <g key={item.id}>
                {item.areaPath ? (
                  <path d={item.areaPath} fill={item.color} fillOpacity={0.1} />
                ) : null}
                {item.points.length > 1 ? (
                  <path
                    d={item.linePath}
                    fill="none"
                    stroke={item.color}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ) : null}
                {item.points.length === 1 ? (
                  <circle
                    cx={xFor(0)}
                    cy={yFor(item.points[0].revenue)}
                    r={4}
                    fill={item.color}
                    stroke="#2a2a2e"
                    strokeWidth={2}
                  />
                ) : null}
              </g>
            ))}

            {labelIndexes(basePoints.length, width).map((index) => (
              <text
                key={basePoints[index].bucket}
                x={xFor(index)}
                y={height - 8}
                textAnchor={
                  index === 0
                    ? "start"
                    : index === basePoints.length - 1
                      ? "end"
                      : "middle"
                }
                fontSize={labelWidth}
                fill="var(--color-muted)"
                className="tabular-nums"
              >
                {basePoints[index].label}
              </text>
            ))}

            {active ? (
              <>
                <line
                  x1={activeX}
                  x2={activeX}
                  y1={margin.top}
                  y2={baseline}
                  stroke="var(--color-border-hover)"
                  strokeWidth={1}
                />
                {activeSeries.map((item) =>
                  item.point ? (
                    <circle
                      key={item.id}
                      cx={activeX}
                      cy={yFor(item.point.revenue)}
                      r={3.5}
                      fill={item.color}
                      stroke="#2a2a2e"
                      strokeWidth={2}
                    />
                  ) : null,
                )}
              </>
            ) : null}
          </svg>

          {active ? (
            <div
              className="pointer-events-none absolute top-0 z-10 max-h-[190px] overflow-y-auto rounded-md border border-white/10 bg-[#232327] px-3 py-2 shadow-card"
              style={{ left: tooltipLeft, width: tooltipWidth }}
              aria-hidden="true"
            >
              <p className="text-[11px] text-muted">{active.fullLabel}</p>
              <ul className="mt-1.5 space-y-1">
                {activeSeries.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-baseline justify-between gap-3"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="truncate text-[11px] text-muted">
                        {item.name}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] font-semibold tabular-nums text-foreground">
                      {formatMoney(item.point?.revenue ?? 0)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 border-t border-white/10 pt-1.5 text-[10px] text-muted">
                {formatCount(activeOrders)}{" "}
                {activeOrders === 1 ? "order" : "orders"} in this period
              </p>
            </div>
          ) : null}

          <table className="sr-only">
            <caption>
              Revenue by {granularityLabel(granularity)} for {range.label}
              {series.length > 1 ? ", by supermarket" : ""}
            </caption>
            <thead>
              <tr>
                <th scope="col">Period</th>
                {series.map((item) => (
                  <th key={item.id} scope="col">
                    {item.name}
                  </th>
                ))}
                <th scope="col">Orders</th>
              </tr>
            </thead>
            <tbody>
              {basePoints.map((point, index) => (
                <tr key={point.bucket}>
                  <th scope="row">{point.fullLabel}</th>
                  {series.map((item) => (
                    <td key={item.id}>
                      {formatMoney(item.points[index]?.revenue ?? 0)}
                    </td>
                  ))}
                  <td>
                    {formatCount(
                      series.reduce(
                        (sum, item) =>
                          sum + (item.points[index]?.orders ?? 0),
                        0,
                      ),
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </figure>
      )}
    </div>
  );
}

function SeriesLegend({ series }: { series: ChartSeries[] }) {
  if (series.length < 2) return null;

  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-2 px-4 pb-1 pt-3 text-[11px] text-muted sm:px-5">
      {series.map((item) => (
        <li key={item.id} className="inline-flex min-w-0 items-center gap-1.5">
          <span
            className="h-1.5 w-3 shrink-0 rounded-full"
            style={{ backgroundColor: item.color }}
            aria-hidden="true"
          />
          <span className="truncate">{item.name}</span>
        </li>
      ))}
    </ul>
  );
}

export function SalesChart({
  trend,
  range,
  stores,
}: {
  trend: DashboardTrend;
  range: DashboardRangeSummary;
  stores?: DashboardSupermarketBreakdown[];
}) {
  const titleId = useId();
  const bySupermarket = Boolean(stores && stores.length > 0);
  const series = buildSeries(trend, stores);

  return (
    <Panel aria-labelledby={titleId}>
      <PanelHeader
        titleId={titleId}
        title="Sales trend"
        description={`Confirmed revenue${
          bySupermarket ? " by supermarket" : ""
        } · ${granularityLabel(trend.granularity)} · ${range.label}`}
        action={<PanelLink href="/sales">View sales</PanelLink>}
      />

      {trend.points.length === 0 ? (
        <PanelEmpty
          title="No sales in this period"
          description="The trend appears as soon as a confirmed sale is recorded."
        />
      ) : (
        <>
          <div className="relative px-4 pt-4 sm:px-5">
            <ChartPlot
              series={series}
              range={range}
              granularity={trend.granularity}
            />
          </div>
          <SeriesLegend series={series} />
          <p className="border-t border-border/70 px-4 py-2.5 text-[11px] text-muted sm:px-5">
            {bySupermarket
              ? "One line per registered supermarket. Sales are attributed to the supermarket of the staff member who confirmed the order."
              : "Confirmed revenue only — cancelled sales and unconfirmed payments are excluded."}
          </p>
        </>
      )}
    </Panel>
  );
}
