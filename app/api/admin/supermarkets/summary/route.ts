// GET /api/admin/supermarkets/summary - Cross-supermarket summary rollup
// (admin only). Aggregates staff seats, owned products, confirmed sales,
// and stock movements per registered supermarket. Every product belongs to
// exactly one supermarket — there is no shared catalogue. Used by the admin
// dashboard, sales, products, barcodes, stock movements, and settings pages.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { json, serverError } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/request";
import {
  SUPERMARKET_MANAGER_LIMIT,
  SUPERMARKET_MARKETMASTER_LIMIT,
  serializeSupermarket,
} from "@/services/supermarket.service";

async function handleGET(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  try {
    const supermarkets = await prisma.supermarket.findMany({
      orderBy: { name: "asc" },
    });

    const [staffGroups, productGroups, saleGroups, movementGroups] =
      await Promise.all([
        prisma.user.groupBy({
          by: ["supermarketId", "role"],
          where: {
            supermarketId: { not: null },
            role: { in: ["manager", "marketmaster"] },
            isActive: true,
          },
          _count: { _all: true },
        }),
        prisma.product.groupBy({
          by: ["supermarketId"],
          where: { supermarketId: { not: null } },
          _count: { _all: true },
        }),
        prisma.sale.groupBy({
          by: ["userId"],
          where: {
            userId: { not: null },
            status: { not: "cancelled" },
            OR: [
              { payment: { is: { status: "confirmed" } } },
              { payment: { is: null }, paymentConfirmed: true },
            ],
          },
          _sum: { finalAmount: true },
          _count: { _all: true },
        }),
        prisma.stockMovement.groupBy({
          by: ["performedById", "movementType"],
          where: { performedById: { not: null } },
          _sum: { quantity: true },
        }),
      ]);

    const actorIds = new Set<string>();
    for (const group of saleGroups) {
      if (group.userId) actorIds.add(group.userId.toString());
    }
    for (const group of movementGroups) {
      if (group.performedById) actorIds.add(group.performedById.toString());
    }
    const actors = actorIds.size
      ? await prisma.user.findMany({
          where: { id: { in: Array.from(actorIds).map((id) => BigInt(id)) } },
          select: { id: true, supermarketId: true },
        })
      : [];
    const supermarketByActor = new Map(
      actors.map((actor) => [
        actor.id.toString(),
        actor.supermarketId?.toString() ?? null,
      ]),
    );

    const staffCount = new Map<string, number>();
    for (const group of staffGroups) {
      if (group.supermarketId) {
        staffCount.set(
          `${group.supermarketId.toString()}:${group.role}`,
          group._count._all,
        );
      }
    }
    const productCount = new Map<string, number>();
    for (const group of productGroups) {
      if (group.supermarketId) {
        productCount.set(
          group.supermarketId.toString(),
          group._count._all,
        );
      }
    }
    const salesBySupermarket = new Map<
      string,
      { orders: number; revenue: number }
    >();
    for (const group of saleGroups) {
      if (!group.userId) continue;
      const supermarketId = supermarketByActor.get(group.userId.toString());
      if (!supermarketId) continue;
      const current = salesBySupermarket.get(supermarketId) ?? {
        orders: 0,
        revenue: 0,
      };
      current.orders += group._count._all;
      current.revenue += Number(group._sum.finalAmount ?? 0);
      salesBySupermarket.set(supermarketId, current);
    }
    const movementsBySupermarket = new Map<
      string,
      { inUnits: number; outUnits: number }
    >();
    for (const group of movementGroups) {
      if (!group.performedById) continue;
      const supermarketId = supermarketByActor.get(
        group.performedById.toString(),
      );
      if (!supermarketId) continue;
      const current = movementsBySupermarket.get(supermarketId) ?? {
        inUnits: 0,
        outUnits: 0,
      };
      if (group.movementType === "IN") {
        current.inUnits += group._sum.quantity ?? 0;
      } else if (group.movementType === "OUT") {
        current.outUnits += group._sum.quantity ?? 0;
      }
      movementsBySupermarket.set(supermarketId, current);
    }

    const summaries = supermarkets.map((supermarket) => {
      const id = supermarket.id.toString();
      const sales = salesBySupermarket.get(id) ?? { orders: 0, revenue: 0 };
      const movements = movementsBySupermarket.get(id) ?? {
        inUnits: 0,
        outUnits: 0,
      };
      return {
        ...serializeSupermarket(supermarket, {
          managers: staffCount.get(`${id}:manager`) ?? 0,
          marketmasters: staffCount.get(`${id}:marketmaster`) ?? 0,
        }),
        productsCount: productCount.get(id) ?? 0,
        salesOrders: sales.orders,
        salesRevenue: sales.revenue,
        movementsIn: movements.inUnits,
        movementsOut: movements.outUnits,
      };
    });

    return json({
      supermarkets: summaries,
      totals: {
        supermarkets: summaries.length,
        managers: summaries.reduce((sum, s) => sum + s.managersCount, 0),
        marketmasters: summaries.reduce(
          (sum, s) => sum + s.marketmastersCount,
          0,
        ),
        products: summaries.reduce((sum, s) => sum + s.productsCount, 0),
        salesOrders: summaries.reduce((sum, s) => sum + s.salesOrders, 0),
        salesRevenue: summaries.reduce((sum, s) => sum + s.salesRevenue, 0),
        movementsIn: summaries.reduce((sum, s) => sum + s.movementsIn, 0),
        movementsOut: summaries.reduce((sum, s) => sum + s.movementsOut, 0),
      },
      managerLimit: SUPERMARKET_MANAGER_LIMIT,
      marketmasterLimit: SUPERMARKET_MARKETMASTER_LIMIT,
    });
  } catch (error) {
    console.error("Supermarket summary failed:", error);
    return serverError("Unable to load supermarket summary.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
