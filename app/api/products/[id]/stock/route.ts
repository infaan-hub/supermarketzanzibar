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
import { normalizeRole } from "@/lib/auth/roles";
import { notifySupermarketUsers } from "@/lib/notifications";
import { canAccessProduct } from "@/lib/supermarket-access";
import { createProductBarcode } from "@/services/barcode.service";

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
      return forbidden("This product belongs to another supermarket.");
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

    const generatedBarcodes: string[] = [];
    for (let index = 1; index <= quantity; index += 1) {
      const barcode = `${product.barcode}-${randomUUID().slice(0, 8).toUpperCase()}-${index}`;
      const label = await createProductBarcode({
        productId,
        barcode,
        isPrimary: false,
      });
      generatedBarcodes.push(label.barcode);
    }

    // Managers are notified when an admin or marketmaster adds stock to
    // their supermarket.
    const actorRole = normalizeRole(guard.user.role);
    if (
      product.supermarketId &&
      (actorRole === "admin" || actorRole === "marketmaster")
    ) {
      await notifySupermarketUsers(product.supermarketId, ["manager"], {
        type: "STOCK_ADDED",
        severity: "info",
        title: "Stock added",
        body: `${guard.user.fullName || guard.user.username} added ${quantity} unit(s) of "${product.name}" (now ${fullProduct.quantity}).`,
        linkPath: `/products/${productId.toString()}`,
        entityType: "PRODUCT",
        entityId: productId.toString(),
        excludeUserId: guard.user.id,
      });
    }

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
