// GET    /api/notifications - List the signed-in user's notifications.
//        Listing first expires notifications older than 72 hours and runs
//        the end-of-day pending-payment sweep for managers/administrators.
// DELETE /api/notifications?id=<id> | ?all=true - Delete own notification(s).
// Marking read lives at POST /api/notifications/read.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, json, serverError } from "@/lib/http";
import { requireStaff } from "@/lib/auth/request";
import {
  deleteExpiredNotifications,
  sweepDailyLowStockDigest,
  sweepDailySalesDigest,
  sweepEndedSubscriptionAdminAlerts,
  sweepOverduePendingPayments,
  sweepSubscriptionExpiry,
  sweepWeeklyAdminDigest,
} from "@/lib/notifications";

export const dynamic = "force-dynamic";

async function handleGET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  try {
    const takeParam = Number(
      new URL(request.url).searchParams.get("limit") ?? 30,
    );
    const take = Number.isFinite(takeParam)
      ? Math.min(Math.max(Math.trunc(takeParam), 1), 100)
      : 30;

    await deleteExpiredNotifications(guard.user.id);
    await sweepOverduePendingPayments(guard.user);
    await sweepSubscriptionExpiry(guard.user);
    await sweepDailySalesDigest(guard.user);
    await sweepDailyLowStockDigest(guard.user);
    await sweepWeeklyAdminDigest(guard.user);
    await sweepEndedSubscriptionAdminAlerts(guard.user);

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { recipientId: guard.user.id },
        orderBy: { createdAt: "desc" },
        take,
      }),
      prisma.notification.count({
        where: { recipientId: guard.user.id, isRead: false },
      }),
    ]);

    return json({
      notifications: notifications.map((notification) => ({
        id: notification.id,
        supermarketId: notification.supermarketId
          ? notification.supermarketId.toString()
          : null,
        type: notification.type,
        severity: notification.severity,
        title: notification.title,
        body: notification.body,
        linkPath: notification.linkPath,
        entityType: notification.entityType,
        entityId: notification.entityId,
        isRead: notification.isRead,
        readAt: notification.readAt
          ? notification.readAt.toISOString()
          : null,
        createdAt: notification.createdAt.toISOString(),
      })),
      unreadCount,
    });
  } catch (error) {
    console.error("List notifications failed:", error);
    return serverError("Unable to load notifications.");
  }
}

async function handleDELETE(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  const searchParams = new URL(request.url).searchParams;
  const clearAll = searchParams.get("all") === "true";
  const rawId = searchParams.get("id")?.trim() ?? "";
  if (!clearAll && !rawId) {
    return badRequest("Provide a notification id or ?all=true.");
  }

  try {
    await prisma.notification.deleteMany({
      where: clearAll
        ? { recipientId: guard.user.id }
        : { recipientId: guard.user.id, id: rawId },
    });

    const unreadCount = await prisma.notification.count({
      where: { recipientId: guard.user.id, isRead: false },
    });

    return json({ ok: true, unreadCount });
  } catch (error) {
    console.error("Delete notifications failed:", error);
    return serverError("Unable to delete notifications.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const DELETE = withRls(handleDELETE);
