// GET  /api/barcodes?productId=...  - List labels for one product (or all active labels when omitted).
// POST /api/barcodes                - Attach a pack/shelf label (marketmaster/manager/admin).

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { requireProductManager, requireStaff } from "@/lib/auth/request";
import {
  badRequest,
  conflict,
  created,
  forbidden,
  json,
  notFound,
  serverError,
  serviceUnavailable,
  validationError,
} from "@/lib/http";
import { prisma } from "@/lib/db";
import {
  canAccessProduct,
  resolveStoreScope,
} from "@/lib/supermarket-access";
import { isValidCode128, normalizeBarcode } from "@/lib/barcodes";
import {
  BarcodeError,
  createProductBarcode,
  listAllBarcodes,
  listProductBarcodes,
} from "@/services/barcode.service";

async function handleGET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(request.url);
  const productIdParam = searchParams.get("productId");
  const supermarketParam = searchParams.get("supermarketId")?.trim();

  try {
    if (!productIdParam) {
      const requestedSupermarketId =
        supermarketParam && /^\d+$/.test(supermarketParam)
          ? BigInt(supermarketParam)
          : undefined;
      // Isolation: store staff are forced to their own supermarket.
      const scope = resolveStoreScope(guard.user, requestedSupermarketId);
      if (scope.type === "none") {
        return json({ barcodes: [] });
      }
      const barcodes = await listAllBarcodes(
        scope.type === "store" ? scope.supermarketId : undefined,
      );
      return json({ barcodes });
    }

    let productId: bigint;
    try {
      productId = BigInt(productIdParam);
    } catch {
      return badRequest("productId must be a numeric product id.");
    }

    const ownedProduct = await prisma.product.findUnique({
      where: { id: productId },
      select: { supermarketId: true },
    });
    if (ownedProduct && !canAccessProduct(guard.user, ownedProduct.supermarketId)) {
      return forbidden("This product belongs to another supermarket.");
    }

    const barcodes = await listProductBarcodes(productId);
    return json({
      barcodes: barcodes.map((b) => ({
        id: b.id,
        barcode: b.barcode,
        barcodeType: b.barcodeType,
        unitId: b.unitId,
        quantityMultiplier: b.quantityMultiplier.toFixed(3),
        isPrimary: b.isPrimary,
        createdAt: b.createdAt,
      })),
    });
  } catch (error) {
    console.error("List product barcodes failed:", error);
    return serverError("Unable to list barcodes.");
  }
}

async function handlePOST(request: NextRequest) {
  const guard = await requireProductManager(request);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("A JSON body is required.");
  }

  if (typeof body !== "object" || body === null) {
    return badRequest("A JSON body is required.");
  }

  const input = body as Record<string, unknown>;
  const barcode = normalizeBarcode(
    typeof input.barcode === "string" ? input.barcode : "",
  );

  if (!isValidCode128(barcode)) {
    return validationError({
      barcode: ["Enter 1-80 printable ASCII characters (Code 128)."],
    });
  }

  let productId: bigint;
  try {
    productId = BigInt(
      typeof input.productId === "string" || typeof input.productId === "number"
        ? input.productId
        : "",
    );
  } catch {
    return validationError({
      productId: ["A numeric productId is required."],
    });
  }

  let quantityMultiplier: Prisma.Decimal;
  try {
    quantityMultiplier = new Prisma.Decimal(
      input.quantityMultiplier === undefined ? 1 : String(input.quantityMultiplier),
    );
  } catch {
    return validationError({
      quantityMultiplier: ["quantityMultiplier must be a number."],
    });
  }

  if (!quantityMultiplier.gt(0) || quantityMultiplier.gt(100_000)) {
    return validationError({
      quantityMultiplier: ["quantityMultiplier must be greater than 0."],
    });
  }

  if (!quantityMultiplier.isInteger()) {
    return validationError({
      quantityMultiplier: ["quantityMultiplier must be a whole number."],
    });
  }

  const barcodeType =
    typeof input.barcodeType === "string"
      ? input.barcodeType.trim().toLowerCase()
      : "code128";

  if (barcodeType !== "code128") {
    return validationError({
      barcodeType: ['Only "code128" labels are supported.'],
    });
  }

  const unitId = typeof input.unitId === "string" ? input.unitId.trim() : null;
  if (unitId && unitId.length > 50) {
    return validationError({
      unitId: ["unitId must be 50 characters or fewer."],
    });
  }

  try {
    const ownedProduct = await prisma.product.findUnique({
      where: { id: productId },
      select: { supermarketId: true },
    });
    if (ownedProduct && !canAccessProduct(guard.user, ownedProduct.supermarketId)) {
      return forbidden("This product belongs to another supermarket.");
    }

    const barcodeRecord = await createProductBarcode({
      productId,
      barcode,
      barcodeType,
      unitId,
      quantityMultiplier,
      isPrimary: input.isPrimary === true,
    });

    return created({
      id: barcodeRecord.id,
      barcode: barcodeRecord.barcode,
      barcodeType: barcodeRecord.barcodeType,
      unitId: barcodeRecord.unitId,
      quantityMultiplier: barcodeRecord.quantityMultiplier.toFixed(3),
      isPrimary: barcodeRecord.isPrimary,
      createdAt: barcodeRecord.createdAt,
    });
  } catch (error) {
    if (error instanceof BarcodeError) {
      if (error.code === "not_found") return notFound(error.message);
      if (error.code === "conflict") return conflict(error.message);
      if (error.code === "unavailable") return serviceUnavailable(error.message);
      return badRequest(error.message);
    }

    console.error("Create product barcode failed:", error);
    return serverError("Unable to create this barcode.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const POST = withRls(handlePOST);
