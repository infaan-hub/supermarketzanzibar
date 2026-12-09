// PATCH /api/payments/[id] - Confirm or update a payment's reconciliation status (marketmaster/manager/admin).

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, json, notFound, serverError } from "@/lib/http";
import { requirePos } from "@/lib/auth/request";
import {
  createNotification,
  notifySupermarketUsers,
} from "@/lib/notifications";

const ALLOWED_STATUSES = new Set(["confirmed", "pending", "failed", "refunded"]);

async function handlePATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requirePos(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid payment ID.");
  const paymentId = BigInt(id);

  let body: Record<string, unknown>;
  try {
    const raw = await request.json();
    if (!raw || typeof raw !== "object") return badRequest("Invalid JSON body.");
    body = raw as Record<string, unknown>;
  } catch {
    return badRequest("Invalid JSON body.");
  }

  const nextStatus = typeof body.status === "string" ? body.status.trim() : "";
  if (!ALLOWED_STATUSES.has(nextStatus)) {
    return badRequest("status must be confirmed, pending, failed, or refunded.");
  }

  try {
    const existing = await prisma.payment.findUnique({
      where: { id: paymentId },
      include: { sale: true },
    });
    if (!existing) return notFound("Payment not found.");

    const updated = await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: nextStatus,
          ...(nextStatus === "confirmed"
            ? { confirmedById: guard.user.id }
            : {}),
        },
        include: {
          sale: true,
          confirmedBy: { select: { fullName: true, username: true } },
        },
      });

      await tx.sale.update({
        where: { id: existing.saleId },
        data: {
          paymentConfirmed: nextStatus === "confirmed",
          ...(nextStatus === "confirmed" &&
          existing.sale.status === "pending_payment"
            ? { status: "completed" }
            : {}),
        },
      });

      return payment;
    });

    // Notifications (best-effort) on status transitions.
    const saleUserId = existing.sale.userId;
    const saleSupermarketId = saleUserId
      ? (
          await prisma.user.findUnique({
            where: { id: saleUserId },
            select: { supermarketId: true },
          })
        )?.supermarketId ?? null
      : null;
    const wasConfirmed = existing.status === "confirmed";
    const wasPending = existing.status === "pending";
    if (nextStatus === "pending" && !wasPending) {
      await notifySupermarketUsers(saleSupermarketId, ["manager"], {
        type: "PAYMENT_PENDING",
        severity: "warning",
        title: "Payment pending confirmation",
        body: `Sale #${existing.saleId.toString()} (${updated.controlNumber}) is awaiting payment confirmation.`,
        linkPath: "/payments",
        entityType: "SALE",
        entityId: existing.saleId.toString(),
        dedupeKeyBase: `PAYMENT_PENDING:${existing.saleId.toString()}`,
      });
      if (saleUserId) {
        await createNotification({
          recipientId: saleUserId,
          supermarketId: saleSupermarketId,
          type: "PAYMENT_PENDING",
          severity: "warning",
          title: "Payment pending confirmation",
          body: `Sale #${existing.saleId.toString()} (${updated.controlNumber}) is awaiting payment confirmation.`,
          linkPath: "/payments",
          entityType: "SALE",
          entityId: existing.saleId.toString(),
          dedupeKey: `PAYMENT_PENDING:${existing.saleId.toString()}:${saleUserId.toString()}`,
        });
      }
    } else if (nextStatus === "confirmed" && !wasConfirmed && saleUserId && saleUserId !== guard.user.id) {
      // The cashier who made the sale gets the receipt-ready notification;
      // the confirmer themselves only sees the immediate confirmation toast.
      await createNotification({
        recipientId: saleUserId,
        supermarketId: saleSupermarketId,
        type: "PAYMENT_CONFIRMED",
        severity: "success",
        title: "Payment confirmed — receipt ready",
        body: `Sale #${existing.saleId.toString()} (${updated.controlNumber}) payment was confirmed. The receipt is ready to view or print.`,
        linkPath: `/receipt/${existing.saleId.toString()}`,
        entityType: "SALE",
        entityId: existing.saleId.toString(),
        dedupeKey: `PAYMENT_CONFIRMED:${existing.saleId.toString()}:${saleUserId.toString()}`,
      });
    }

    return json({
      id: updated.id.toString(),
      saleId: updated.saleId.toString(),
      controlNumber: updated.controlNumber,
      amount: Number(updated.sale.finalAmount),
      paymentMethod: updated.paymentMethod,
      status: updated.status,
      confirmedBy:
        updated.confirmedBy?.fullName || updated.confirmedBy?.username || null,
      updatedAt: updated.updatedAt,
    });
  } catch (error) {
    console.error("Update payment failed:", error);
    return serverError("Unable to update payment.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const PATCH = withRls(handlePATCH);
