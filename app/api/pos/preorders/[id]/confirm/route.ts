// POST /api/pos/preorders/[id]/confirm - Acknowledge a customer preorder.
//
// Moves a pending customer order into `processing` so the POS can collect
// payment on the next screen. Completed orders are returned unchanged, making
// the action safe to retry.

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, conflict, forbidden, json, notFound, serverError } from "@/lib/http";
import { requirePos } from "@/lib/auth/request";
import { canAccessSale, getSaleAccessShape } from "@/lib/supermarket-access";
import { recordAuditLog } from "@/lib/audit";

function parseSaleId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  try {
    const parsed = BigInt(raw);
    return parsed > 0n ? parsed : null;
  } catch {
    return null;
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requirePos(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const saleId = parseSaleId(id);
  if (!saleId) return badRequest("Invalid order ID.");

  try {
    const existing = await prisma.sale.findUnique({
      where: { id: saleId },
      include: { payment: { select: { status: true } } },
    });
    if (!existing) return notFound("Order not found.");
    const shape = await getSaleAccessShape(saleId);
    if (shape && !canAccessSale(guard.user, shape)) {
      return forbidden("This order belongs to another supermarket.");
    }
    if (existing.status === "cancelled") {
      return conflict("This order was cancelled and cannot be confirmed.");
    }

    const nextStatus =
      existing.status === "pending" || existing.status === "pending_payment"
        ? "processing"
        : existing.status;

    if (nextStatus !== existing.status) {
      await prisma.sale.update({
        where: { id: saleId },
        data: { status: nextStatus },
      });
    }

    await recordAuditLog({
      actorId: guard.user.id,
      action: "PREORDER_CONFIRMED",
      entityType: "SALE",
      entityId: saleId.toString(),
      summary: `Customer preorder #${saleId.toString()} confirmed at POS.`,
    }).catch(() => undefined);

    return json({
      id: saleId.toString(),
      orderNumber: `#${saleId.toString()}`,
      status: nextStatus,
      paymentStatus:
        existing.payment?.status ??
        (existing.paymentConfirmed ? "confirmed" : "pending"),
    });
  } catch (error) {
    console.error("Confirm preorder failed:", error);
    return serverError("Unable to confirm this order.");
  }
}
