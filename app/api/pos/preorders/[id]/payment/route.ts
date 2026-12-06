// POST /api/pos/preorders/[id]/payment - Collect payment for a preorder.
//
// The customer order already reserved stock when it was placed, so this route
// never deducts inventory again. It confirms the payment, completes the sale,
// stamps the reserved unit barcodes as sold, and returns the printable receipt.

import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, conflict, forbidden, json, notFound, serverError } from "@/lib/http";
import { requirePos } from "@/lib/auth/request";
import { canAccessSale, getSaleAccessShape } from "@/lib/supermarket-access";
import { recordAuditLog } from "@/lib/audit";
import { generateReceipt } from "@/lib/receipt";
import { markSaleBarcodesSold } from "@/services/barcode-sale.service";

const VALID_METHODS = new Set(["cash", "mobile_money", "card", "bank_transfer"]);

function parseSaleId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  try {
    const parsed = BigInt(raw);
    return parsed > 0n ? parsed : null;
  } catch {
    return null;
  }
}

function generateControlNumber(): string {
  const digits = randomBytes(6)
    .reduce((acc, b) => acc + String(b % 10), "")
    .slice(0, 10);
  return `SZ${digits}`;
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

  let body: Record<string, unknown> = {};
  try {
    const raw = await request.json().catch(() => null);
    if (raw && typeof raw === "object") body = raw as Record<string, unknown>;
  } catch {
    body = {};
  }

  const rawMethod =
    typeof body.paymentMethod === "string"
      ? body.paymentMethod.trim().toLowerCase()
      : "";
  if (rawMethod && !VALID_METHODS.has(rawMethod)) {
    return badRequest("Invalid payment method.");
  }

  try {
    const existing = await prisma.sale.findUnique({
      where: { id: saleId },
      include: {
        payment: true,
        items: {
          include: { product: { select: { name: true } } },
          orderBy: { id: "asc" },
        },
      },
    });
    if (!existing) return notFound("Order not found.");
    const shape = await getSaleAccessShape(saleId);
    if (shape && !canAccessSale(guard.user, shape)) {
      return forbidden("This order belongs to another supermarket.");
    }
    if (existing.status === "cancelled") {
      return conflict("This order was cancelled and cannot be paid.");
    }

    const paymentMethod =
      rawMethod || existing.payment?.paymentMethod || existing.paymentMethod;
    const controlNumber =
      existing.payment?.controlNumber || generateControlNumber();

    const quantities = new Map<bigint, number>();
    for (const item of existing.items) {
      quantities.set(
        item.productId,
        (quantities.get(item.productId) ?? 0) + item.quantity,
      );
    }

    await prisma.$transaction(async (tx) => {
      if (existing.payment) {
        await tx.payment.update({
          where: { id: existing.payment.id },
          data: {
            status: "confirmed",
            paymentMethod,
            confirmedById: guard.user.id,
          },
        });
      } else {
        await tx.payment.create({
          data: {
            saleId,
            controlNumber,
            paymentMethod,
            status: "confirmed",
            confirmedById: guard.user.id,
          },
        });
      }

      await tx.sale.update({
        where: { id: saleId },
        data: {
          status: "completed",
          paymentConfirmed: true,
          paymentMethod,
        },
      });

      // Existing customer orders already consumed their labels. This is
      // idempotent and fills in any older order that predates sold tracking.
      await markSaleBarcodesSold(tx, saleId, quantities);
    });

    const subtotal = Number(existing.totalAmount);
    const discount = Number(existing.discount);
    const grandTotal = Number(existing.finalAmount);

    const receipt = generateReceipt({
      saleId: saleId.toString(),
      controlNumber,
      customerFullName: existing.customerFullName,
      customerEmail: existing.customerEmail,
      items: existing.items.map((item) => ({
        productId: item.productId.toString(),
        productName: item.product.name,
        price: Number(item.price),
        quantity: item.quantity,
        lineTotal: Number(item.total),
      })),
      subtotal,
      discount,
      grandTotal,
      paymentMethod,
      paymentStatus: "confirmed",
      createdAt: existing.createdAt,
    });

    await recordAuditLog({
      actorId: guard.user.id,
      action: "PREORDER_PAYMENT_CONFIRMED",
      entityType: "SALE",
      entityId: saleId.toString(),
      summary: `Preorder #${saleId.toString()} paid via ${paymentMethod}.`,
    }).catch(() => undefined);

    return json({
      sale: {
        id: saleId.toString(),
        orderNumber: `#${saleId.toString()}`,
        customerFullName: existing.customerFullName,
        customerEmail: existing.customerEmail,
        paymentMethod,
        status: "completed",
        subtotal,
        discount,
        grandTotal,
        paymentStatus: "confirmed",
        controlNumber,
        createdAt: existing.createdAt,
      },
      receipt,
    });
  } catch (error) {
    console.error("Confirm preorder payment failed:", error);
    return serverError("Unable to confirm this payment.");
  }
}
