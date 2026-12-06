// Per-supermarket dashboard breakdown.
//
// The all-supermarkets admin dashboard shows one section per registered
// supermarket. Sales are attributed through the cashier's `User.supermarketId`
// (the same rule as the scoped dashboard), while inventory mirrors the scoped
// product list: products assigned to the supermarket plus the shared catalogue.
// Shared products therefore appear under every supermarket, which is why the
// inventory panel carries an explicit note.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { DashboardBucket, DashboardPeriod } from "@/lib/dashboard-range";
import { metricDelta } from "@/lib/dashboard-metrics";
import { BUSINESS_TIME_ZONE } from "@/lib/timezone";
import { LOW_STOCK_THRESHOLD } from "@/lib/inventory";
import type {
  DashboardInventory,
  DashboardStockMovement,
  DashboardSupermarketBreakdown,
  DashboardTopSeller,
  DashboardTrendPoint,
} from "@/types/api";

const TOP_SELLERS_LIMIT = 5;
const STOCK_MOVEMENT_LIMIT = 4;

function toNumber(
  value: Prisma.Decimal | number | string | null | undefined,
): number {
  if (value === null || value === undefined) return 0;
  const parsed = typeof value === "number" ? value : Number(value.toString());
  return Number.isFinite(parsed) ? parsed : 0;
}

interface BreakdownTrendRow {
  supermarket_id: bigint;
  bucket: Date;
  orders: number;
  revenue: string;
}

interface BreakdownTotalsRow {
  supermarket_id: bigint;
  orders: number;
  revenue: string;
}

interface BreakdownInventoryRow {
  supermarket_id: bigint | null;
  active_products: number;
  total_units: number;
  stock_value: string;
  low_stock: number;
  out_of_stock: number;
}

interface BreakdownTopSellerRow {
  supermarket_id: bigint;
  product_id: bigint;
  quantity: number;
  revenue: string;
  rank_position: bigint;
}

interface BreakdownMovementRow {
  id: bigint;
  supermarket_id: bigint;
  product_name: string;
  movement_type: string;
  quantity: number;
  date: Date;
}

const EMPTY_INVENTORY: DashboardInventory = {
  activeProducts: 0,
  totalUnits: 0,
  lowStockCount: 0,
  outOfStockCount: 0,
  stockValue: 0,
};

function inventoryFromRow(
  row: BreakdownInventoryRow | undefined,
): DashboardInventory {
  if (!row) return { ...EMPTY_INVENTORY };
  return {
    activeProducts: row.active_products,
    totalUnits: row.total_units,
    lowStockCount: row.low_stock,
    outOfStockCount: row.out_of_stock,
    stockValue: toNumber(row.stock_value),
  };
}

function addInventory(
  left: DashboardInventory,
  right: DashboardInventory,
): DashboardInventory {
  return {
    activeProducts: left.activeProducts + right.activeProducts,
    totalUnits: left.totalUnits + right.totalUnits,
    lowStockCount: left.lowStockCount + right.lowStockCount,
    outOfStockCount: left.outOfStockCount + right.outOfStockCount,
    stockValue: left.stockValue + right.stockValue,
  };
}

function buildTrendPoints(
  buckets: DashboardBucket[],
  rows: Map<number, { revenue: number; orders: number }>,
): DashboardTrendPoint[] {
  return buckets.map((bucket) => {
    const found = rows.get(bucket.start.getTime());
    return {
      bucket: bucket.start.toISOString(),
      label: bucket.label,
      fullLabel: bucket.fullLabel,
      revenue: found?.revenue ?? 0,
      orders: found?.orders ?? 0,
    };
  });
}

/**
 * Loads one dashboard slice per registered supermarket for an aggregate
 * dashboard request. Returns an empty list when no supermarket is registered.
 */
export async function getDashboardSupermarketBreakdown(
  period: DashboardPeriod,
  buckets: DashboardBucket[],
): Promise<DashboardSupermarketBreakdown[]> {
  const supermarkets = await prisma.supermarket.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, location: true },
  });
  if (supermarkets.length === 0) return [];

  const [
    trendRows,
    previousRows,
    inventoryRows,
    topSellerRows,
    movementRows,
  ] = await Promise.all([
    prisma.$queryRaw<BreakdownTrendRow[]>`
      SELECT
        u.supermarket_id AS supermarket_id,
        date_trunc(
          ${period.granularity}::text,
          s.created_at AT TIME ZONE ${BUSINESS_TIME_ZONE}::text
        ) AT TIME ZONE ${BUSINESS_TIME_ZONE}::text AS bucket,
        COUNT(*)::int AS orders,
        COALESCE(SUM(s.final_amount), 0)::text AS revenue
      FROM supermarketzanzibar_sale s
      LEFT JOIN supermarketzanzibar_payment p ON p.sale_id = s.id
      JOIN supermarketzanzibar_customuser u ON u.id = s.user_id
      WHERE s.created_at >= ${period.start}
        AND s.created_at < ${period.end}
        AND s.status <> 'cancelled'
        AND u.supermarket_id IS NOT NULL
        AND (
          p.status = 'confirmed'
          OR (p.id IS NULL AND s.payment_confirmed = true)
        )
      GROUP BY u.supermarket_id, 2
      ORDER BY u.supermarket_id, 2
    `,
    prisma.$queryRaw<BreakdownTotalsRow[]>`
      SELECT
        u.supermarket_id AS supermarket_id,
        COUNT(*)::int AS orders,
        COALESCE(SUM(s.final_amount), 0)::text AS revenue
      FROM supermarketzanzibar_sale s
      LEFT JOIN supermarketzanzibar_payment p ON p.sale_id = s.id
      JOIN supermarketzanzibar_customuser u ON u.id = s.user_id
      WHERE s.created_at >= ${period.previousStart}
        AND s.created_at < ${period.previousEnd}
        AND s.status <> 'cancelled'
        AND u.supermarket_id IS NOT NULL
        AND (
          p.status = 'confirmed'
          OR (p.id IS NULL AND s.payment_confirmed = true)
        )
      GROUP BY u.supermarket_id
    `,
    prisma.$queryRaw<BreakdownInventoryRow[]>`
      SELECT
        supermarket_id,
        COUNT(*) FILTER (WHERE is_active)::int AS active_products,
        COALESCE(SUM(quantity) FILTER (WHERE is_active), 0)::int AS total_units,
        COALESCE(SUM(quantity * cost_price) FILTER (WHERE is_active), 0)::text AS stock_value,
        COUNT(*) FILTER (WHERE is_active AND quantity <= ${LOW_STOCK_THRESHOLD})::int AS low_stock,
        COUNT(*) FILTER (WHERE is_active AND quantity <= 0)::int AS out_of_stock
      FROM supermarketzanzibar_product
      GROUP BY supermarket_id
    `,
    prisma.$queryRaw<BreakdownTopSellerRow[]>`
      SELECT supermarket_id, product_id, quantity, revenue, rank_position
      FROM (
        SELECT
          u.supermarket_id AS supermarket_id,
          si.product_id AS product_id,
          SUM(si.quantity)::int AS quantity,
          COALESCE(SUM(si.total), 0)::text AS revenue,
          ROW_NUMBER() OVER (
            PARTITION BY u.supermarket_id
            ORDER BY SUM(si.quantity) DESC, si.product_id ASC
          ) AS rank_position
        FROM supermarketzanzibar_saleitem si
        JOIN supermarketzanzibar_sale s ON s.id = si.sale_id
        LEFT JOIN supermarketzanzibar_payment p ON p.sale_id = s.id
        JOIN supermarketzanzibar_customuser u ON u.id = s.user_id
        WHERE s.created_at >= ${period.start}
          AND s.created_at < ${period.end}
          AND s.status <> 'cancelled'
          AND u.supermarket_id IS NOT NULL
          AND (
            p.status = 'confirmed'
            OR (p.id IS NULL AND s.payment_confirmed = true)
          )
        GROUP BY u.supermarket_id, si.product_id
      ) ranked
      WHERE rank_position <= ${TOP_SELLERS_LIMIT}
      ORDER BY supermarket_id, rank_position
    `,
    prisma.$queryRaw<BreakdownMovementRow[]>`
      SELECT id, supermarket_id, product_name, movement_type, quantity, date
      FROM (
        SELECT
          sm.id AS id,
          u.supermarket_id AS supermarket_id,
          pr.name AS product_name,
          sm.movement_type AS movement_type,
          sm.quantity AS quantity,
          sm.date AS date,
          ROW_NUMBER() OVER (
            PARTITION BY u.supermarket_id
            ORDER BY sm.date DESC, sm.id DESC
          ) AS rank_position
        FROM supermarketzanzibar_stockmovement sm
        JOIN supermarketzanzibar_customuser u ON u.id = sm.performed_by_id
        JOIN supermarketzanzibar_product pr ON pr.id = sm.product_id
        WHERE u.supermarket_id IS NOT NULL
      ) ranked
      WHERE rank_position <= ${STOCK_MOVEMENT_LIMIT}
      ORDER BY supermarket_id, date DESC, id DESC
    `,
  ]);

  const sharedInventory = inventoryFromRow(
    inventoryRows.find((row) => row.supermarket_id === null),
  );

  const trendByStore = new Map<
    string,
    Map<number, { revenue: number; orders: number }>
  >();
  for (const row of trendRows) {
    const storeId = row.supermarket_id.toString();
    let storeTrend = trendByStore.get(storeId);
    if (!storeTrend) {
      storeTrend = new Map();
      trendByStore.set(storeId, storeTrend);
    }
    storeTrend.set(row.bucket.getTime(), {
      revenue: toNumber(row.revenue),
      orders: row.orders,
    });
  }

  const previousByStore = new Map<string, { revenue: number; orders: number }>();
  for (const row of previousRows) {
    const storeId = row.supermarket_id.toString();
    const current = previousByStore.get(storeId) ?? {
      revenue: 0,
      orders: 0,
    };
    current.revenue += toNumber(row.revenue);
    current.orders += row.orders;
    previousByStore.set(storeId, current);
  }

  const inventoryByStore = new Map<string, DashboardInventory>();
  for (const row of inventoryRows) {
    if (row.supermarket_id === null) continue;
    inventoryByStore.set(
      row.supermarket_id.toString(),
      inventoryFromRow(row),
    );
  }

  const topSellerRowsByStore = new Map<string, BreakdownTopSellerRow[]>();
  for (const row of topSellerRows) {
    const storeId = row.supermarket_id.toString();
    const rows = topSellerRowsByStore.get(storeId) ?? [];
    rows.push(row);
    topSellerRowsByStore.set(storeId, rows);
  }

  const movementRowsByStore = new Map<string, BreakdownMovementRow[]>();
  for (const row of movementRows) {
    const storeId = row.supermarket_id.toString();
    const rows = movementRowsByStore.get(storeId) ?? [];
    rows.push(row);
    movementRowsByStore.set(storeId, rows);
  }

  const topProductIds = Array.from(
    new Set(topSellerRows.map((row) => row.product_id.toString())),
  );
  const topProducts = topProductIds.length
    ? await prisma.product.findMany({
        where: { id: { in: topProductIds.map((id) => BigInt(id)) } },
        select: { id: true, name: true },
      })
    : [];
  const productNameById = new Map(
    topProducts.map((product) => [product.id.toString(), product.name]),
  );

  return supermarkets.map((supermarket) => {
    const storeId = supermarket.id.toString();
    const points = buildTrendPoints(
      buckets,
      trendByStore.get(storeId) ?? new Map(),
    );
    const currentRevenue = points.reduce(
      (sum, point) => sum + point.revenue,
      0,
    );
    const currentOrders = points.reduce((sum, point) => sum + point.orders, 0);
    const previous = previousByStore.get(storeId) ?? {
      revenue: 0,
      orders: 0,
    };
    const previousAverage = previous.orders
      ? previous.revenue / previous.orders
      : 0;

    const topSellers: DashboardTopSeller[] = (
      topSellerRowsByStore.get(storeId) ?? []
    ).map((row) => ({
      productId: row.product_id.toString(),
      name:
        productNameById.get(row.product_id.toString()) ?? "Unknown product",
      quantity: row.quantity,
      revenue: toNumber(row.revenue),
    }));

    const stockMovements: DashboardStockMovement[] = (
      movementRowsByStore.get(storeId) ?? []
    ).map((movement) => ({
      id: movement.id.toString(),
      product: movement.product_name,
      type: movement.movement_type,
      quantity: movement.quantity,
      date: movement.date.toISOString(),
    }));

    return {
      id: storeId,
      name: supermarket.name,
      location: supermarket.location,
      metrics: {
        revenue: metricDelta(currentRevenue, previous.revenue),
        orders: metricDelta(currentOrders, previous.orders),
        averageOrderValue: metricDelta(
          currentOrders ? currentRevenue / currentOrders : 0,
          previousAverage,
        ),
      },
      trend: {
        granularity: period.granularity,
        points,
      },
      inventory: addInventory(
        inventoryByStore.get(storeId) ?? EMPTY_INVENTORY,
        sharedInventory,
      ),
      topSellers,
      stockMovements,
    };
  });
}
