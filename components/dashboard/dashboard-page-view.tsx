"use client";

import { useState } from "react";
import type { DashboardRange } from "@/types/api";
import { useDashboard } from "@/hooks/useDashboard";
import { useAuth } from "@/components/auth/auth-provider";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { DashboardError } from "@/components/dashboard/dashboard-error";
import { DashboardNotice } from "@/components/dashboard/dashboard-notice";
import { MetricStrip } from "@/components/dashboard/metric-strip";
import { ProductProfitability } from "@/components/dashboard/product-profitability";
import { SupermarketScopeSelect } from "@/components/admin/supermarket-scope-select";
import { SupermarketSummary } from "@/components/admin/supermarket-summary";
import { useSupermarketScope } from "@/hooks/useSupermarketScope";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";
import { isManagerOnlyRole, isMarketMasterRole } from "@/lib/auth/roles";
import { SalesChart } from "@/components/dashboard/sales-chart";
import { PaymentMethods } from "@/components/dashboard/payment-methods";
import { InventorySummary } from "@/components/dashboard/inventory-summary";
import { RecentSales } from "@/components/dashboard/recent-sales";
import { TopSellers } from "@/components/dashboard/top-sellers";
import { StockActivity } from "@/components/dashboard/stock-activity";

export function DashboardPageView({
  variant = "default",
}: {
  variant?: "default" | "manager" | "market" | "admin";
}) {
  // Manager/Market dashboards omit the live orders, popular products, and
  // stock activity sections entirely.
  const hideActivitySections = variant === "manager" || variant === "market";
  // Admin view uses the compact two-panel layout without Recent Sales.
  const compactLayout = variant === "admin";
  const [range, setRange] = useState<DashboardRange>("today");
  const { user } = useAuth();
  const { supermarketId: adminScopeId } = useSupermarketScope();
  const scopedSupermarketId =
    variant === "admin" && adminScopeId !== "all"
      ? adminScopeId
      : (isMarketMasterRole(user?.role) || isManagerOnlyRole(user?.role)) &&
          user?.supermarket_id
        ? user.supermarket_id
        : undefined;
  const { data, loading, refreshing, error, lastUpdated, refresh } =
    useDashboard(range, scopedSupermarketId);

  const userName =
    user?.full_name?.trim().split(/\s+/)[0] ||
    user?.username ||
    null;

  if (!data && loading) {
    return <DashboardSkeleton />;
  }

  if (!data) {
    return (
      <DashboardError
        error={error ?? new Error("No dashboard data was returned.")}
        onRetry={refresh}
      />
    );
  }

  const currentRangeData = data.range.key === range;
  if (error && !currentRangeData) {
    return <DashboardError error={error} onRetry={refresh} />;
  }

  const refreshError = error && currentRangeData ? error : null;

  return (
    <div className="mx-auto w-full max-w-[1360px] space-y-5">
      <DashboardHeader
        data={data}
        lastUpdated={lastUpdated}
        range={range}
        onRangeChange={setRange}
        refreshing={refreshing}
        onRefresh={refresh}
        userName={userName}
        hideIntro={hideActivitySections}
      />

      {refreshError ? (
        <DashboardNotice error={refreshError} onRetry={refresh} />
      ) : null}

      <div className="space-y-5 sm:space-y-6" aria-busy={refreshing}>
        <SupermarketBrand />
        <SupermarketScopeSelect />
        {variant === "admin" && <SupermarketSummary />}

        <MetricStrip data={data} />

        {variant === "manager" && data.productProfitability ? (
          <ProductProfitability
            profitability={data.productProfitability}
            rangeLabel={data.range.label}
          />
        ) : null}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
          <SalesChart
            trend={data.trend}
            range={data.range}
            stores={data.supermarkets}
          />
          <PaymentMethods methods={data.paymentMethods} />
        </div>

        <InventorySummary
          inventory={data.inventory}
          stores={data.supermarkets}
        />

        {hideActivitySections ? null : compactLayout ? (
          <div className="grid gap-5 xl:grid-cols-2">
            <TopSellers
              sellers={data.topSellers}
              rangeLabel={data.range.label}
              stores={data.supermarkets}
            />
            <StockActivity
              movements={data.stockMovements}
              stores={data.supermarkets}
            />
          </div>
        ) : (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <RecentSales sales={data.recentSales} />
            <div className="space-y-5">
              <TopSellers
                sellers={data.topSellers}
                rangeLabel={data.range.label}
                stores={data.supermarkets}
              />
              <StockActivity
                movements={data.stockMovements}
                stores={data.supermarkets}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
