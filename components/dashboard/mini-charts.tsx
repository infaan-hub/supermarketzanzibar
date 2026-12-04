"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

export type MiniChartSegment = {
  label: string;
  value: number;
  color: string;
};

function normalise(values: number[]): number[] {
  return values.length > 0 ? values : [0];
}

/**
 * Smooth area/line sparkline used by the live KPI cards. The path is drawn
 * with a CSS dash animation so a refresh visibly redraws the series.
 */
export function Sparkline({
  values,
  color = "#4CAF50",
  variant = "area",
  label,
  className,
}: {
  values: number[];
  color?: string;
  variant?: "area" | "line";
  label: string;
  className?: string;
}) {
  const gradientId = useId().replace(/:/g, "");
  const series = normalise(values);
  const width = 240;
  const height = 60;
  const padding = 4;
  const max = Math.max(...series, 1);
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;
  const step = series.length > 1 ? innerWidth / (series.length - 1) : 0;

  const xFor = (index: number) =>
    series.length > 1 ? padding + index * step : width / 2;
  const yFor = (value: number) =>
    padding + innerHeight - (value / max) * innerHeight;

  const linePath = series
    .map(
      (value, index) =>
        `${index === 0 ? "M" : "L"} ${xFor(index).toFixed(2)} ${yFor(
          value,
        ).toFixed(2)}`,
    )
    .join(" ");
  const baseline = padding + innerHeight;
  const areaPath =
    series.length > 1
      ? `${linePath} L ${xFor(series.length - 1).toFixed(2)} ${baseline.toFixed(
          2,
        )} L ${xFor(0).toFixed(2)} ${baseline.toFixed(2)} Z`
      : "";
  const lastValue = series[series.length - 1] ?? 0;

  return (
    <figure className={cn("m-0 w-full", className)}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-14 w-full overflow-visible"
        role="img"
        aria-label={label}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.34" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>

        {variant === "area" && areaPath ? (
          <path
            d={areaPath}
            fill={`url(#${gradientId})`}
            className="chart-area"
          />
        ) : null}

        {series.length > 1 ? (
          <path
            d={linePath}
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            pathLength={1}
            className="chart-line"
          />
        ) : null}

        <circle
          cx={xFor(series.length - 1)}
          cy={yFor(lastValue)}
          r={3.2}
          fill={color}
          stroke="#2a2a2e"
          strokeWidth={2}
        />
      </svg>
      <figcaption className="sr-only">{label}</figcaption>
    </figure>
  );
}

/** Compact bar chart for order counts and other discrete series. */
export function MiniBars({
  values,
  color = "#38BDF8",
  label,
  className,
}: {
  values: number[];
  color?: string;
  label: string;
  className?: string;
}) {
  const series = normalise(values);
  const max = Math.max(...series, 1);

  return (
    <figure className={cn("m-0 w-full", className)}>
      <div
        className="flex h-14 items-end gap-[3px]"
        role="img"
        aria-label={label}
      >
        {series.map((value, index) => {
          const isLast = index === series.length - 1;
          const height = value > 0 ? Math.max(8, (value / max) * 100) : 4;
          return (
            <span
              key={index}
              className="chart-bar min-w-0 flex-1 rounded-t-[3px]"
              style={{
                height: `${height}%`,
                backgroundColor:
                  value > 0
                    ? isLast
                      ? color
                      : `${color}59`
                    : "rgba(255,255,255,0.10)",
                animationDelay: `${Math.min(index * 22, 420)}ms`,
              }}
            />
          );
        })}
      </div>
      <figcaption className="sr-only">{label}</figcaption>
    </figure>
  );
}

/**
 * Donut/gauge. `total` lets a single segment render as a partial gauge while
 * the remaining ring stays as a track.
 */
export function DonutChart({
  segments,
  total,
  size = 86,
  thickness = 9,
  label,
  children,
}: {
  segments: MiniChartSegment[];
  total?: number;
  size?: number;
  thickness?: number;
  label: string;
  children?: React.ReactNode;
}) {
  const denominator =
    total ?? segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        role="img"
        aria-label={label}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.07)"
          strokeWidth={thickness}
        />
        {segments.map((segment) => {
          const value = Math.max(0, segment.value);
          const length =
            denominator > 0 ? (value / denominator) * circumference : 0;
          const dashOffset = -offset;
          offset += length;
          if (length <= 0) return null;
          return (
            <circle
              key={segment.label}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={segment.color}
              strokeWidth={thickness}
              strokeDasharray={`${length} ${circumference - length}`}
              strokeDashoffset={dashOffset}
              className="chart-ring"
            />
          );
        })}
      </svg>
      {children ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** Thin stacked bar for stock health and capacity mixes. */
export function StackedBar({
  segments,
  total,
  label,
  className,
}: {
  segments: MiniChartSegment[];
  total?: number;
  label: string;
  className?: string;
}) {
  const denominator =
    total ?? segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);

  return (
    <figure className={cn("m-0 w-full", className)}>
      <div
        className="flex h-3 w-full overflow-hidden rounded-full bg-white/[0.07]"
        role="img"
        aria-label={label}
      >
        {segments.map((segment) => {
          const percent =
            denominator > 0
              ? (Math.max(0, segment.value) / denominator) * 100
              : 0;
          if (percent <= 0) return null;
          return (
            <span
              key={segment.label}
              className="h-full first:rounded-l-full last:rounded-r-full"
              style={{
                width: `${percent}%`,
                backgroundColor: segment.color,
              }}
            />
          );
        })}
      </div>
      <figcaption className="sr-only">{label}</figcaption>
    </figure>
  );
}

export function ChartLegend({
  segments,
  total,
  className,
}: {
  segments: MiniChartSegment[];
  total?: number;
  className?: string;
}) {
  const denominator =
    total ?? segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);

  return (
    <ul
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10px] text-muted",
        className,
      )}
    >
      {segments.map((segment) => {
        const percent =
          denominator > 0
            ? Math.round((Math.max(0, segment.value) / denominator) * 100)
            : 0;
        return (
          <li key={segment.label} className="inline-flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: segment.color }}
            />
            <span>
              {segment.label}{" "}
              <span className="font-semibold tabular-nums text-white/85">
                {percent}%
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
