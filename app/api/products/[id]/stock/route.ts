// POST /api/products/[id]/stock - Add stock units to a product and generate
// a unique barcode for each added unit.
//
// The product type is fully automatic at this point; stock additions are
// barcode-per-unit so every incoming unit of stock has its own scannable label.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { badRequest, forbidden, json, notFound, serverError, validationError } from "@/lib/http";
import { requireProductManager } from "@/lib/auth/request";
import { notifyManagersStockAdded } from "@/lib/notifications";
import { canAccessProduct } from "@/lib/supermarket-access";
import {
  createProductBarcode,
  generateUnitBarcodes,
} from "@/services/barcode.service";

function parseProductId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  try {
    const parsed = BigInt(raw);
    return parsed > 0n ? parsed : null;
  } catch {
    return null;
  }
}

async function handlePOST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireProductManager(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const productId = parseProductId(id);
  if (!productId) return badRequest("Invalid product ID.");

  let body: Record<string, unknown>;
  try {
    const raw = await request.json();
    if (!raw || typeof raw !== "object") return badRequest("A JSON body is required.");
    body = raw as Record<string, unknown>;
  } catch {
    return badRequest("A JSON body is required.");
  }

  const quantity = Number(body.quantity);
  if (!Number.isFinite(quantity) || !Number.isInteger(quantity) || quantity <= 0) {
    return validationError({
      quantity: ["Stock quantity must be a positive whole number."],
    });
  }

  try {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        name: true,
        barcode: true,
        quantity: true,
        price: true,
        isActive: true,
        supermarketId: true,
      },
    });
    if (!product) return notFound("Product not found.");
    if (!canAccessProduct(guard.user, product.supermarketId)) {
      return forbidden("This product belongs to another store.");
    }

    const fullProduct = await prisma.$transaction(async (tx) => {
      const updated = await tx.product.update({
        where: { id: productId },
        data: { quantity: product.quantity + quantity },
        select: {
          id: true,
          name: true,
          barcode: true,
          quantity: true,
          price: true,
          isActive: true,
        },
      });
      if (quantity > 0) {
        await tx.stockMovement.create({
          data: {
            productId,
            quantity,
            movementType: "IN",
            performedById: guard.user.id,
          },
        });
      }
      return updated;
    });

    // Compact 12-digit codes print and scan reliably on the small
    // 30x20mm / 40x25mm cards; fall back to the old long format only on
    // legacy databases without the compact-code sequence.
    let unitBarcodes: string[];
    try {
      unitBarcodes = await generateUnitBarcodes(quantity);
    } catch {
      unitBarcodes = Array.from(
        { length: quantity },
        (_, index) =>
          `${product.barcode}-${randomUUID().slice(0, 8).toUpperCase()}-${index + 1}`,
      );
    }

    const generatedBarcodes: string[] = [];
    for (const barcode of unitBarcodes) {
      const label = await createProductBarcode({
        productId,
        barcode,
        isPrimary: false,
      });
      generatedBarcodes.push(label.barcode);
    }

    // Managers are notified of stock added by any user (manager,
    // marketmaster, or admin); the actor themselves is excluded.
    await notifyManagersStockAdded({
      productId,
      productName: product.name,
      supermarketId: product.supermarketId,
      quantityAdded: quantity,
      newQuantity: fullProduct.quantity,
      actorId: guard.user.id,
      actorName: guard.user.fullName || guard.user.username,
    });

    return json({
      detail: "Stock added.",
      quantity,
      barcodesGenerated: generatedBarcodes.length,
      product: {
        id: fullProduct.id.toString(),
        quantity: fullProduct.quantity,
      },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return notFound("Product not found.");
    }
    console.error("Add product stock failed:", error);
    return serverError("Unable to add stock.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const POST = withRls(handlePOST);
