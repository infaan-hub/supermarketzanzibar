// GET  /api/notifications        - List the signed-in user's notifications.
// POST /api/notifications/read   - Mark one (or all) notifications as read.
//
// Listing first runs the end-of-day pending-payment sweep for managers and
// administrators so overdue payments surface as critical notifications.

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, json, serverError } from "@/lib/http";
import { requireStaff } from "@/lib/auth/request";
import { sweepOverduePendingPayments } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  try {
    const takeParam = Number(
      new URL(request.url).searchParams.get("limit") ?? 30,
    );
    const take = Number.isFinite(takeParam)
      ? Math.min(Math.max(Math.trunc(takeParam), 1), 100)
      : 30;

    await sweepOverduePendingPayments(guard.user);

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

export async function POST(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  let body: Record<string, unknown> | null = null;
  try {
    body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
  } catch {
    body = null;
  }

  const markAll = body?.all === true;
  const rawId = typeof body?.id === "string" ? body.id.trim() : "";
  if (!markAll && !rawId) {
    return badRequest("Provide a notification id or { all: true }.");
  }

  try {
    await prisma.notification.updateMany({
      where: markAll
        ? { recipientId: guard.user.id, isRead: false }
        : { recipientId: guard.user.id, id: rawId },
      data: { isRead: true, readAt: new Date() },
    });

    const unreadCount = await prisma.notification.count({
      where: { recipientId: guard.user.id, isRead: false },
    });

    return json({ ok: true, unreadCount });
  } catch (error) {
    console.error("Mark notifications read failed:", error);
    return serverError("Unable to update notifications.");
  }
}
