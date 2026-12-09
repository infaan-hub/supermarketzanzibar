// GET /api/stock - List current stock levels for active products.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { json, serverError } from "@/lib/http";
import { requireStaff } from "@/lib/auth/request";
import { resolveStoreScope } from "@/lib/supermarket-access";
import { findStockLevels } from "@/lib/stock";

async function handleGET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  try {
    const supermarketParam = request.nextUrl.searchParams
      .get("supermarketId")
      ?.trim();
    const requestedSupermarketId =
      supermarketParam && /^\d+$/.test(supermarketParam)
        ? BigInt(supermarketParam)
        : undefined;
    // Isolation: store staff are forced to their own supermarket server-side.
    const scope = resolveStoreScope(guard.user, requestedSupermarketId);
    if (scope.type === "none") {
      return json({ stock: [] });
    }
    const stock = await findStockLevels(
      scope.type === "store" ? scope.supermarketId : undefined,
    );

    return json({
      stock: stock.map((s) => ({
        productId: s.productId.toString(),
        productName: s.productName,
        barcode: s.barcode,
        category:
          s.category && s.categoryId
            ? { id: s.categoryId.toString(), name: s.category }
            : null,
        quantity: s.quantity,
        price: s.price,
        costPrice: s.costPrice,
        lowStockThreshold: s.lowStockThreshold,
        reorderLevel: s.reorderLevel,
      })),
    });
  } catch (error) {
    console.error("List stock failed:", error);
    return serverError();
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
