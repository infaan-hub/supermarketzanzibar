// GET  /api/goods-received — List goods receipt records.
// POST /api/goods-received — Receive supplier stock (optionally linked to
//                            a PO) into product stock inside a single
//                            atomic transaction.

import type { NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireInventory } from "@/lib/auth/request";
import {
  canAccessProduct,
  isStoreStaffRole,
  resolveStoreScope,
} from "@/lib/supermarket-access";
import { normalizeRole } from "@/lib/auth/roles";
import {
  badRequest,
  created,
  forbidden,
  json,
  notFound,
  serverError,
  validationError,
} from "@/lib/http";
import { recordAuditLog } from "@/lib/audit";

export const dynamic = "force-dynamic";

const receiveSchema = z.object({
  purchaseOrderId: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().trim().regex(/^\d+$/, "Invalid product."),
        quantity: z.coerce.number().int().min(1).max(500_000),
      }),
    )
    .min(1, "Add at least one received item."),
});

export async function GET(request: NextRequest) {
  const guard = await requireInventory(request);
  if (!guard.ok) return guard.response;

  try {
    // Isolation: staff see receipts for their own supermarket's products
    // (or received by their store's staff); suppliers only their own.
    const scope = resolveStoreScope(guard.user);
    let receiptWhere: Prisma.GoodsReceiptWhereInput = {};
    if (normalizeRole(guard.user.role) === "supplier") {
      const supplier = await prisma.supplier.findFirst({
        where: { userId: guard.user.id },
        select: { id: true },
      });
      receiptWhere = supplier
        ? { supplierId: supplier.id }
        : { id: { in: [] } };
    } else if (scope.type === "store") {
      receiptWhere = {
        OR: [
          {
            purchaseOrder: {
              items: {
                some: { product: { supermarketId: scope.supermarketId } },
              },
            },
          },
          { receivedBy: { supermarketId: scope.supermarketId } },
        ],
      };
    } else if (scope.type === "none") {
      receiptWhere = { id: { in: [] } };
    }

    const receipts = await prisma.goodsReceipt.findMany({
      where: receiptWhere,
      include: {
        purchaseOrder: {
          select: {
            id: true,
            orderNumber: true,
            supplierId: true,
            supplier: { select: { companyName: true } },
          },
        },
        receivedBy: { select: { fullName: true, username: true } },
      },
      orderBy: { receivedAt: "desc" },
      take: 100,
    });

    return json({
      receipts: receipts.map((r) => ({
        id: r.id,
        receiptNumber: r.receiptNumber,
        purchaseOrderId: r.purchaseOrderId,
        orderNumber: r.purchaseOrder?.orderNumber ?? null,
        supplierName: r.purchaseOrder?.supplier.companyName ?? "Direct Delivery",
        supplierId: r.purchaseOrder?.supplierId?.toString() ?? r.supplierId?.toString() ?? null,
        receivedBy:
          r.receivedBy?.fullName || r.receivedBy?.username || "Staff",
        notes: r.notes,
        receivedAt: r.receivedAt,
      })),
    });
  } catch (error) {
    console.error("List goods receipts failed:", error);
    return serverError();
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireInventory(request);
  if (!guard.ok) return guard.response;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return badRequest("A valid JSON body is required.");
  }

  const parsed = receiveSchema.safeParse(raw);
  if (!parsed.success) {
    return validationError(
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  try {
    const poId = parsed.data.purchaseOrderId || null;
    let poSupplierId: bigint | null = null;
    if (poId) {
      const po = await prisma.purchaseOrder.findUnique({
        where: { id: poId },
        select: { id: true, status: true, supplierId: true },
      });
      if (!po) return notFound("Purchase order not found.");
      if (po.status === "cancelled") {
        return badRequest("Cannot receive goods against a cancelled purchase order.");
      }
      poSupplierId = po.supplierId;
    }

    // Isolation: received products must belong to the caller's supermarket
    // (suppliers: only products they supply).
    const receivedIds = Array.from(
      new Set(parsed.data.items.map((i) => BigInt(i.productId))),
    );
    const receivedProducts = await prisma.product.findMany({
      where: { id: { in: receivedIds } },
      select: { id: true, name: true, supermarketId: true, supplierId: true },
    });
    const receivedById = new Map(
      receivedProducts.map((p) => [p.id.toString(), p]),
    );
    if (isStoreStaffRole(guard.user.role)) {
      for (const item of parsed.data.items) {
        const prod = receivedById.get(item.productId);
        if (!prod) return notFound(`Product ${item.productId} not found.`);
        if (!canAccessProduct(guard.user, prod.supermarketId)) {
          return forbidden(
            `"${prod.name}" belongs to another supermarket and cannot be received here.`,
          );
        }
      }
    } else if (normalizeRole(guard.user.role) === "supplier") {
      const supplier = await prisma.supplier.findFirst({
        where: { userId: guard.user.id },
        select: { id: true },
      });
      for (const item of parsed.data.items) {
        const prod = receivedById.get(item.productId);
        if (!prod) return notFound(`Product ${item.productId} not found.`);
        if (!supplier || prod.supplierId !== supplier.id) {
          return forbidden(`"${prod.name}" is not supplied by you.`);
        }
      }
    }

    const now = new Date();
    const receiptNumber = `GRN-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${Math.floor(
      1000 + Math.random() * 9000,
    )}`;

    const result = await prisma.$transaction(async (tx) => {
      const totalUnits = parsed.data.items.reduce(
        (sum, item) => sum + item.quantity,
        0,
      );

      const receipt = await tx.goodsReceipt.create({
        data: {
          receiptNumber,
          purchaseOrderId: poId,
          supplierId: poSupplierId,
          receivedById: guard.user.id,
          totalUnits,
          notes: parsed.data.notes ?? "",
          receivedAt: now,
        },
      });

      for (const item of parsed.data.items) {
        const productId = BigInt(item.productId);
        const prod = await tx.product.findUnique({
          where: { id: productId },
          select: { id: true, name: true },
        });
        if (!prod) {
          throw new Error(`Product ${item.productId} not found.`);
        }

        // 1. Increment master Product.quantity.
        await tx.product.update({
          where: { id: productId },
          data: { quantity: { increment: item.quantity } },
        });

        // 2. Record StockMovement ledger row.
        await tx.stockMovement.create({
          data: {
            productId,
            quantity: item.quantity,
            movementType: "IN",
            performedById: guard.user.id,
            reference: receiptNumber,
            notes: parsed.data.notes ?? "Goods received note",
          },
        });

        // 3. Update matching PurchaseOrderItem receivedQuantity if PO linked.
        if (poId) {
          const poItem = await tx.purchaseOrderItem.findFirst({
            where: { purchaseOrderId: poId, productId },
          });
          if (poItem) {
            await tx.purchaseOrderItem.update({
              where: { id: poItem.id },
              data: { receivedQuantity: { increment: item.quantity } },
            });
          }
        }
      }

      // 4. Refresh PO status to partially_received or received.
      if (poId) {
        const allItems = await tx.purchaseOrderItem.findMany({
          where: { purchaseOrderId: poId },
        });
        const allComplete =
          allItems.length > 0 &&
          allItems.every((i) => i.receivedQuantity >= i.orderedQuantity);
        await tx.purchaseOrder.update({
          where: { id: poId },
          data: { status: allComplete ? "received" : "partially_received" },
        });
      }

      return { receipt, totalUnits };
    });

    await recordAuditLog({
      actorId: guard.user.id,
      action: "GOODS_RECEIVED",
      entityType: "GOODS_RECEIPT",
      entityId: result.receipt.id,
      summary: `Recorded ${receiptNumber} (${result.totalUnits} unit(s) received).`,
    });

    return created({
      receipt: {
        id: result.receipt.id,
        receiptNumber: result.receipt.receiptNumber,
        totalUnits: result.totalUnits,
        receivedAt: result.receipt.receivedAt,
      },
    });
  } catch (error) {
    console.error("Goods receipt failed:", error);
    return serverError(
      error instanceof Error ? error.message : "Unable to record goods receipt.",
    );
  }
}
