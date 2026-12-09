// GET  /api/stock/movements - Paginated & filterable stock movement audit ledger
//        (filters: type, productId, performedById, supermarketId, search, dates).
// POST /api/stock/movements - Receive (IN) or issue (OUT) stock by barcode.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import {
  badRequest,
  conflict,
  forbidden,
  json,
  notFound,
  serverError,
  validationError,
} from "@/lib/http";
import { prisma } from "@/lib/db";
import { requireInventory, requireStaff } from "@/lib/auth/request";
import {
  canAccessProduct,
  isStoreStaffRole,
  resolveStoreScope,
} from "@/lib/supermarket-access";
import { isValidCode128, normalizeBarcode } from "@/lib/barcodes";
import { normalizeRole } from "@/lib/auth/roles";
import {
  notifyStockLevelCrossing,
  notifySupermarketUsers,
} from "@/lib/notifications";
import {
  ensureUnsoldUnitBarcodes,
  resolveBarcode,
} from "@/services/barcode.service";
import { recordAuditLog } from "@/lib/audit";

type MovementType = "IN" | "OUT";

class StockAdjustmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StockAdjustmentError";
  }
}

/** Currency amounts are reported to the nearest cent (TZS displays whole). */
function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

async function handleGET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type")?.trim().toUpperCase();
    const productId = searchParams.get("productId")?.trim();
    const performedById = searchParams.get("performedById")?.trim();
    const supermarketId = searchParams.get("supermarketId")?.trim();
    const search = searchParams.get("search")?.trim();
    const start = searchParams.get("start")?.trim();
    const end = searchParams.get("end")?.trim();
    const take = searchParams.get("take");
    const page = searchParams.get("page");

    const where: Prisma.StockMovementWhereInput = {};
    if (type === "IN" || type === "OUT") {
      where.movementType = type;
    }
    if (productId && /^\d+$/.test(productId)) {
      where.productId = BigInt(productId);
    }
    if (performedById && /^\d+$/.test(performedById)) {
      where.performedById = BigInt(performedById);
    }
    // Scope the ledger by the product's owning supermarket. Store staff
    // are forced to their own store server-side regardless of the request.
    const requestedSupermarketId =
      supermarketId && /^\d+$/.test(supermarketId)
        ? BigInt(supermarketId)
        : undefined;
    const scope = resolveStoreScope(guard.user, requestedSupermarketId);
    const productWhere: Prisma.ProductWhereInput = {};
    if (scope.type === "store") {
      productWhere.supermarketId = scope.supermarketId;
    } else if (scope.type === "none") {
      where.id = { in: [] };
    }
    if (search) {
      productWhere.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { barcode: { contains: search, mode: "insensitive" } },
      ];
    }
    if (Object.keys(productWhere).length > 0) {
      where.product = productWhere;
    }
    if (start || end) {
      where.date = {};
      if (start) where.date.gte = new Date(start);
      if (end) {
        const endDate = new Date(end);
        if (/^\d{4}-\d{2}-\d{2}$/.test(end)) {
          endDate.setUTCHours(23, 59, 59, 999);
        }
        where.date.lte = endDate;
      }
    }

    const takeNum = take ? Math.min(Math.max(Number(take), 1), 200) : 50;
    const pageNum = page ? Math.max(Number(page), 1) : 1;

    const [movements, total, inAgg, outAgg] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        include: {
          product: {
            select: {
              name: true,
              barcode: true,
              price: true,
              costPrice: true,
              quantity: true,
              category: { select: { name: true } },
              supermarket: { select: { name: true } },
            },
          },
          // Sale-linked movements carry the line revenue and the sale-level
          // discount, so the ledger can report realised profit per movement.
          saleItem: {
            select: {
              saleId: true,
              total: true,
              sale: { select: { totalAmount: true, discount: true } },
            },
          },
          performedBy: {
            select: {
              id: true,
              fullName: true,
              role: true,
              supermarketId: true,
              supermarket: { select: { name: true } },
            },
          },
        },
        orderBy: { date: "desc" },
        take: takeNum,
        skip: pageNum > 1 ? (pageNum - 1) * takeNum : undefined,
      }),
      prisma.stockMovement.count({ where }),
      prisma.stockMovement.aggregate({
        where: { ...where, movementType: "IN" },
        _sum: { quantity: true },
      }),
      prisma.stockMovement.aggregate({
        where: { ...where, movementType: "OUT" },
        _sum: { quantity: true },
      }),
    ]);

    const totalIn = inAgg._sum.quantity ?? 0;
    const totalOut = outAgg._sum.quantity ?? 0;

    return json({
      movements: movements.map((m) => {
        const unitPrice = Number(m.product.price);
        const unitCost = Number(m.product.costPrice);
        const cost = roundMoney(unitCost * m.quantity);

        // Realised profit only exists for POS sales: line revenue less the
        // cost of the units and the sale-level discount allocated to the line
        // by its share of the pre-discount subtotal (same rule as the
        // dashboard's Product Profit & Stock panel).
        const saleTotal = m.saleItem ? Number(m.saleItem.total) : null;
        const saleSubtotal = m.saleItem
          ? Number(m.saleItem.sale.totalAmount)
          : 0;
        const saleDiscount = m.saleItem
          ? Number(m.saleItem.sale.discount)
          : 0;
        const discount =
          saleTotal !== null && saleSubtotal > 0
            ? roundMoney(
                Math.min(
                  saleTotal,
                  Math.max(0, (saleTotal / saleSubtotal) * saleDiscount),
                ),
              )
            : 0;
        const profit =
          saleTotal !== null ? roundMoney(saleTotal - cost - discount) : null;

        return {
          id: m.id.toString(),
          productId: m.productId.toString(),
          productName: m.product.name,
          barcode: m.product.barcode,
          category: m.product.category?.name ?? null,
          supermarketName: m.product.supermarket?.name ?? null,
          movementType: m.movementType,
          quantity: m.quantity,
          unitPrice,
          unitCost,
          cost,
          profit,
          discount,
          stock: m.product.quantity,
          performedBy: m.performedBy
            ? {
                id: m.performedBy.id.toString(),
                name: m.performedBy.fullName,
                role: m.performedBy.role,
                supermarketId: m.performedBy.supermarketId
                  ? m.performedBy.supermarketId.toString()
                  : null,
                supermarketName: m.performedBy.supermarket?.name ?? null,
              }
            : null,
          saleId: m.saleItem ? m.saleItem.saleId.toString() : null,
          date: m.date,
        };
      }),
      summary: {
        totalIn,
        totalOut,
        netChange: totalIn - totalOut,
      },
      pagination: {
        page: pageNum,
        take: takeNum,
        total,
        pages: Math.max(1, Math.ceil(total / takeNum)),
      },
    });
  } catch (error) {
    console.error("List stock movements failed:", error);
    return serverError();
  }
}

async function handlePOST(request: NextRequest) {
  const guard = await requireInventory(request);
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
      barcode: [
        "Scan or enter 1-80 printable ASCII characters (Code 128 or a retail barcode).",
      ],
    });
  }

  const rawMovementType = input.movementType;
  if (rawMovementType !== "IN" && rawMovementType !== "OUT") {
    return validationError({
      movementType: ['movementType must be "IN" or "OUT".'],
    });
  }
  const movementType = rawMovementType as MovementType;

  const rawQuantity = input.quantity ?? 1;
  if (typeof rawQuantity !== "number" && typeof rawQuantity !== "string") {
    return validationError({
      quantity: ["Quantity must be a whole number of packages."],
    });
  }

  const packages = Number(rawQuantity);
  if (!Number.isInteger(packages) || packages <= 0 || packages > 100_000) {
    return validationError({
      quantity: ["Quantity must be a whole number from 1 to 100,000."],
    });
  }

  try {
    const resolved = await resolveBarcode(barcode);
    if (!resolved) {
      return notFound(`No product matches barcode "${barcode}".`);
    }

    const productId = BigInt(resolved.product.id);

    // Isolation: store staff may only move their own supermarket's stock.
    const ownedProduct = await prisma.product.findUnique({
      where: { id: productId },
      select: { supermarketId: true },
    });
    if (!ownedProduct) {
      return notFound(`No product matches barcode "${barcode}".`);
    }
    if (isStoreStaffRole(guard.user.role)) {
      if (!canAccessProduct(guard.user, ownedProduct.supermarketId)) {
        return forbidden("This product belongs to another supermarket.");
      }
    }

    const multiplier = resolved.packaging.quantityMultiplier;
    const units = packages * multiplier;

    if (!Number.isInteger(units) || units <= 0 || units > 2_000_000) {
      return validationError({
        quantity: [
          "The scanned package does not convert to a whole number of base units.",
        ],
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      let product;

      if (movementType === "OUT") {
        const updated = await tx.product.updateMany({
          where: { id: productId, quantity: { gte: units } },
          data: { quantity: { decrement: units } },
        });

        if (updated.count === 0) {
          const current = await tx.product.findUnique({
            where: { id: productId },
            select: { quantity: true, name: true },
          });
          throw new StockAdjustmentError(
            `Not enough stock for "${current?.name ?? resolved.product.name}". Available: ${current?.quantity ?? 0} base units, requested: ${units}.`,
          );
        }

        product = await tx.product.findUniqueOrThrow({
          where: { id: productId },
        });
      } else {
        product = await tx.product.update({
          where: { id: productId },
          data: { quantity: { increment: units } },
        });
      }

      const movement = await tx.stockMovement.create({
        data: {
          productId,
          quantity: units,
          movementType,
          performedById: guard.user.id,
          reference: `BARCODE-${barcode}`,
          notes: `Barcode terminal ${movementType} (${packages} pkg × ${multiplier})`,
        },
      });

      return { movement, product };
    });

    // Stock received here must also gain its per-unit barcode labels.
    if (movementType === "IN") {
      await ensureUnsoldUnitBarcodes(productId).catch((error) => {
        console.error("Per-unit barcode generation failed:", error);
      });
    }

    await recordAuditLog({
      actorId: guard.user.id,
      action: `STOCK_MOVEMENT_${movementType}`,
      entityType: "PRODUCT",
      entityId: productId.toString(),
      summary: `${movementType} ${units} base unit(s) of ${result.product.name} via barcode ${barcode}.`,
    });

    // Notifications (best-effort): stock added by an admin informs the
    // store's manager(s); stock issued out may cross a low/out threshold.
    if (movementType === "IN") {
      if (normalizeRole(guard.user.role) === "admin") {
        await notifySupermarketUsers(ownedProduct.supermarketId, ["manager"], {
          type: "STOCK_ADDED",
          severity: "info",
          title: "Stock added",
          body: `${guard.user.fullName || guard.user.username} added ${units} unit(s) of "${result.product.name}" (now ${result.product.quantity}).`,
          linkPath: `/products/${productId.toString()}`,
          entityType: "PRODUCT",
          entityId: productId.toString(),
          excludeUserId: guard.user.id,
        });
      }
    } else {
      await notifyStockLevelCrossing({
        productId,
        productName: result.product.name,
        supermarketId: ownedProduct.supermarketId,
        previousQuantity: result.product.quantity + units,
        newQuantity: result.product.quantity,
        excludeUserId: guard.user.id,
      });
    }

    return json({
      movement: {
        id: result.movement.id.toString(),
        productId: result.movement.productId.toString(),
        quantity: result.movement.quantity,
        movementType: result.movement.movementType,
        date: result.movement.date,
      },
      product: {
        id: result.product.id.toString(),
        name: result.product.name,
        barcode: result.product.barcode,
        quantity: result.product.quantity,
        unitId: resolved.packaging.unitId,
        quantityMultiplier: multiplier,
      },
      packages,
      units,
    });
  } catch (error) {
    if (error instanceof StockAdjustmentError) {
      return conflict(error.message);
    }

    console.error("Stock movement failed:", error);
    return serverError("Unable to adjust stock for this barcode.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const POST = withRls(handlePOST);
