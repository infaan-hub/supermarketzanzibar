// DELETE /api/barcodes/[id] - Remove a non-primary pack/shelf barcode (marketmaster/manager/admin).

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { requireProductManager } from "@/lib/auth/request";
import {
  badRequest,
  forbidden,
  json,
  notFound,
  serverError,
  serviceUnavailable,
} from "@/lib/http";
import { prisma } from "@/lib/db";
import { canAccessProduct } from "@/lib/supermarket-access";
import { BarcodeError, deleteProductBarcode } from "@/services/barcode.service";

async function handleDELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireProductManager(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  if (!id.trim()) return badRequest("Barcode ID is required.");

  try {
    const label = await prisma.productBarcode.findUnique({
      where: { id: id.trim() },
      select: { product: { select: { supermarketId: true } } },
    });
    if (label && !canAccessProduct(guard.user, label.product.supermarketId)) {
      return forbidden("This barcode belongs to another supermarket.");
    }

    await deleteProductBarcode(id.trim());
    return json({ detail: "Barcode label removed." });
  } catch (error) {
    if (error instanceof BarcodeError) {
      if (error.code === "not_found") return notFound(error.message);
      if (error.code === "unavailable") return serviceUnavailable(error.message);
      return badRequest(error.message);
    }
    console.error("Delete barcode failed:", error);
    return serverError("Unable to remove barcode label.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const DELETE = withRls(handleDELETE);
