// GET   /api/sales/[id] - Full sale detail with items, customer snapshot & payment.
// PATCH /api/sales/[id] - Update sale status (marketmaster/manager/admin). Cancelling a sale
//                         transactionally restocks items and logs IN movements.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, forbidden, json, notFound, serverError } from "@/lib/http";
import { requirePos, requireStaff } from "@/lib/auth/request";
import { canAccessSale, getSaleAccessShape } from "@/lib/supermarket-access";
import { recordAuditLog } from "@/lib/audit";
import { notifySupermarketUsers } from "@/lib/notifications";
import { normalizeRole } from "@/lib/auth/roles";
import { releaseSaleBarcodes } from "@/services/barcode-sale.service";

function parseSaleId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  try {
    const parsed = BigInt(raw);
    return parsed > 0n ? parsed : null;
  } catch {
    return null;
  }
}

async function loadSaleDetail(saleId: bigint) {
  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    include: {
      items: {
        include: { product: { select: { id: true, name: true, barcode: true } } },
        orderBy: { id: "asc" },
      },
      payment: {
        include: { confirmedBy: { select: { fullName: true, username: true } } },
      },
    },
  });

  if (!sale) return null;

  const customerFullName =
    sale.customerFullName.trim() || "Walk-in Customer";

  return {
    id: sale.id.toString(),
    status: sale.status,
    paymentMethod: sale.payment?.paymentMethod ?? sale.paymentMethod,
    paymentConfirmed: sale.paymentConfirmed,
    subtotal: Number(sale.totalAmount),
    discount: Number(sale.discount),
    grandTotal: Number(sale.finalAmount),
    customerFullName,
    customerEmail: sale.customerEmail || "",
    customerPhone: sale.customerPhone || "",
    customerAddress: sale.customerAddress || "",
    deliveryLocation: sale.deliveryLocation,
    createdAt: sale.createdAt,
    updatedAt: sale.updatedAt,
    payment: sale.payment
      ? {
          id: sale.payment.id.toString(),
          controlNumber: sale.payment.controlNumber,
          paymentMethod: sale.payment.paymentMethod,
          status: sale.payment.status,
          confirmedBy:
            sale.payment.confirmedBy?.fullName ||
            sale.payment.confirmedBy?.username ||
            null,
          createdAt: sale.payment.createdAt,
        }
      : null,
    items: sale.items.map((item) => ({
      id: item.id.toString(),
      productId: item.productId.toString(),
      productName: item.product.name,
      barcode: item.product.barcode,
      price: Number(item.price),
      quantity: item.quantity,
      lineTotal: Number(item.total),
    })),
  };
}

async function handleGET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const saleId = parseSaleId(id);
  if (!saleId) return badRequest("Invalid sale ID.");

  try {
    const detail = await loadSaleDetail(saleId);
    if (!detail) return notFound("Sale not found.");
    const shape = await getSaleAccessShape(saleId);
    if (shape && !canAccessSale(guard.user, shape)) {
      return forbidden("This sale belongs to another supermarket.");
    }
    return json(detail);
  } catch (error) {
    console.error("Get sale detail failed:", error);
    return serverError();
  }
}

async function handlePATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requirePos(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const saleId = parseSaleId(id);
  if (!saleId) return badRequest("Invalid sale ID.");

  let body: Record<string, unknown>;
  try {
    const raw = await request.json();
    if (!raw || typeof raw !== "object") return badRequest("Invalid JSON body.");
    body = raw as Record<string, unknown>;
  } catch {
    return badRequest("Invalid JSON body.");
  }

  const nextStatus = typeof body.status === "string" ? body.status.trim() : "";
  const allowedStatuses = new Set([
    "completed",
    "pending_payment",
    "processing",
    "cancelled",
  ]);
  if (!allowedStatuses.has(nextStatus)) {
    return badRequest("Invalid status value.");
  }

  try {
    const existing = await prisma.sale.findUnique({
      where: { id: saleId },
      include: { items: true, payment: true },
    });
    if (!existing) return notFound("Sale not found.");

    const shape = await getSaleAccessShape(saleId);
    if (shape && !canAccessSale(guard.user, shape)) {
      return forbidden("This sale belongs to another supermarket.");
    }

    const shouldRestock =
      nextStatus === "cancelled" && existing.status !== "cancelled";

    await prisma.$transaction(async (tx) => {
      await tx.sale.update({
        where: { id: saleId },
        data: {
          status: nextStatus,
          ...(nextStatus === "cancelled" ? { paymentConfirmed: false } : {}),
        },
      });

      if (shouldRestock) {
        for (const item of existing.items) {
          await tx.product.update({
            where: { id: item.productId },
            data: { quantity: { increment: item.quantity } },
          });

          await tx.stockMovement.create({
            data: {
              productId: item.productId,
              saleItemId: item.id,
              quantity: item.quantity,
              movementType: "IN",
              performedById: guard.user.id,
              reference: `CANCEL-SALE-${saleId.toString()}`,
              notes: "Restocked from cancelled sale",
            },
          });
        }

        if (existing.payment) {
          await tx.payment.update({
            where: { id: existing.payment.id },
            data: { status: "refunded" },
          });
        }

        // Put the physical labels back on sale.
        await releaseSaleBarcodes(tx, saleId);
      }
    });

    await recordAuditLog({
      actorId: guard.user.id,
      action: shouldRestock ? "SALE_CANCELLED_RESTOCKED" : "SALE_STATUS_UPDATED",
      entityType: "SALE",
      entityId: saleId.toString(),
      summary: `Sale #${saleId.toString()} status updated to ${nextStatus}.`,
    });

    // A marketmaster cancelling a sale notifies the store's manager(s).
    if (shouldRestock && normalizeRole(guard.user.role) === "marketmaster") {
      await notifySupermarketUsers(
        shape?.itemSupermarketIds[0] ?? shape?.userSupermarketId ?? null,
        ["manager"],
        {
          type: "SALE_CANCELLED",
          severity: "warning",
          title: "Sale cancelled",
          body: `Sale #${saleId.toString()} was cancelled by ${guard.user.fullName || guard.user.username} and its items were returned to stock.`,
          linkPath: `/sales/${saleId.toString()}`,
          entityType: "SALE",
          entityId: saleId.toString(),
          dedupeKeyBase: `SALE_CANCELLED:${saleId.toString()}`,
          excludeUserId: guard.user.id,
        },
      );
    }

    const detail = await loadSaleDetail(saleId);
    return json(detail);
  } catch (error) {
    console.error("Update sale failed:", error);
    return serverError("Unable to update sale.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const PATCH = withRls(handlePATCH);
