"use client";

import Link from "next/link";
import { useAuth } from "@/components/auth/auth-provider";
import { portalHref } from "@/lib/auth/roles";
import { formatCount, formatMoney, formatMoneyAdaptive } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DashboardProductProfitability } from "@/types/api";
import { Panel, PanelEmpty, PanelHeader, PanelLink } from "./panel";

function moneyClass(value: number): string {
  return value < 0 ? "text-danger" : "text-foreground";
}

export function ProductProfitability({
  profitability,
  rangeLabel,
}: {
  profitability: DashboardProductProfitability;
  rangeLabel: string;
}) {
  const { user } = useAuth();
  const { items, totals } = profitability;

  const totalStats: Array<{ label: string; value: string }> = [
    { label: "Stock cost total", value: formatMoneyAdaptive(totals.stockCostValue) },
    { label: "Retail value", value: formatMoneyAdaptive(totals.retailValue) },
    { label: "Potential profit", value: formatMoneyAdaptive(totals.potentialProfit) },
    {
      label: `Profit earned (${rangeLabel})`,
      value: formatMoneyAdaptive(totals.profitEarned),
    },
    {
      label: `Discount provided (${rangeLabel})`,
      value: formatMoneyAdaptive(totals.discountProvided),
    },
  ];

  return (
    <Panel aria-label="Product profit and stock">
      <PanelHeader
        title="Product Profit & Stock"
        description={`Selling price, cost, and profit for each product (${formatCount(totals.productsCount)} active · ${formatCount(totals.stockUnits)} units in stock) · top ${items.length} by potential profit`}
        action={<PanelLink href="/products">View products</PanelLink>}
      />

      <div className="grid grid-cols-2 border-b border-white/[0.06] sm:grid-cols-5">
        {totalStats.map((stat) => (
          <div key={stat.label} className="px-4 py-3 sm:px-5">
            <p className="truncate text-[10px] font-medium uppercase tracking-wide text-muted">
              {stat.label}
            </p>
            <p className="mt-1 truncate font-display text-base font-semibold tabular-nums text-white sm:text-lg">
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {items.length === 0 ? (
        <PanelEmpty
          title="No active products yet"
          description="Product selling prices, costs, and stock profit will appear here once products are registered."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.06] text-muted">
                <th className="py-2.5 pl-4 pr-3 font-medium sm:pl-5">Product</th>
                <th className="px-3 py-2.5 text-right font-medium">Stock</th>
                <th className="px-3 py-2.5 text-right font-medium">Selling</th>
                <th className="px-3 py-2.5 text-right font-medium">Cost</th>
                <th className="px-3 py-2.5 text-right font-medium">Profit / unit</th>
                <th className="px-3 py-2.5 text-right font-medium">Sold</th>
                <th className="px-3 py-2.5 text-right font-medium">Discount</th>
                <th className="px-3 py-2.5 text-right font-medium">Profit earned</th>
                <th className="py-2.5 pl-3 pr-4 text-right font-medium sm:pr-5">Stock value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {items.map((item) => (
                <tr key={item.productId} className="transition-colors hover:bg-white/[0.03]">
                  <td className="max-w-[220px] py-2.5 pl-4 pr-3 sm:pl-5">
                    <Link
                      href={portalHref(user?.role, `/products/${item.productId}`)}
                      className="block truncate font-medium text-white hover:text-[#7ed784] hover:underline"
                    >
                      {item.name}
                    </Link>
                    <p className="truncate text-[10px] text-muted">
                      {item.barcode}
                      {item.category ? ` · ${item.category}` : ""}
                    </p>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-foreground">
                    {formatCount(item.quantity)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                    {formatMoney(item.price)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                    {formatMoney(item.costPrice)}
                  </td>
                  <td
                    className={cn(
                      "px-3 py-2.5 text-right font-semibold tabular-nums",
                      moneyClass(item.marginPerUnit),
                    )}
                  >
                    {formatMoney(item.marginPerUnit)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                    {formatCount(item.unitsSold)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                    {formatMoney(item.discountProvided)}
                  </td>
                  <td
                    className={cn(
                      "px-3 py-2.5 text-right font-semibold tabular-nums",
                      moneyClass(item.profitEarned),
                    )}
                  >
                    {formatMoney(item.profitEarned)}
                  </td>
                  <td className="py-2.5 pl-3 pr-4 text-right tabular-nums text-foreground sm:pr-5">
                    {formatMoney(item.stockCostValue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
