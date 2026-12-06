// Stock library: stock level queries for the API routes.

import { prisma } from "@/lib/db";
import { LOW_STOCK_THRESHOLD, REORDER_LEVEL } from "@/lib/inventory";

export interface StockLevel {
  productId: bigint;
  productName: string;
  barcode: string;
  categoryId: bigint | null;
  category: string | null;
  quantity: number;
  price: number;
  costPrice: number;
  lowStockThreshold: number;
  reorderLevel: number;
}

/**
 * Stock levels for active products. When `supermarketId` is given, only
 * that supermarket's own products are returned — there is no shared
 * catalogue. Callers resolve the effective scope server-side (see
 * `lib/supermarket-access`).
 */
export async function findStockLevels(
  supermarketId?: bigint,
): Promise<StockLevel[]> {
  const products = await prisma.product.findMany({
    where: {
      isActive: true,
      ...(supermarketId ? { supermarketId } : {}),
    },
    select: {
      id: true,
      name: true,
      barcode: true,
      categoryId: true,
      quantity: true,
      price: true,
      costPrice: true,
      category: { select: { name: true } },
    },
    orderBy: [{ quantity: "asc" }, { name: "asc" }],
  });

  return products.map((p) => ({
    productId: p.id,
    productName: p.name,
    barcode: p.barcode,
    categoryId: p.categoryId,
    category: p.category?.name ?? null,
    quantity: p.quantity,
    price: Number(p.price),
    costPrice: Number(p.costPrice),
    lowStockThreshold: LOW_STOCK_THRESHOLD,
    reorderLevel: REORDER_LEVEL,
  }));
}
