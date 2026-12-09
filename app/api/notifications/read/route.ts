// POST /api/notifications/read - Mark one (or all) of the signed-in user's
// notifications as read.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, json, serverError } from "@/lib/http";
import { requireStaff } from "@/lib/auth/request";

export const dynamic = "force-dynamic";

async function handlePOST(request: NextRequest) {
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

// Apply request-scoped Row-Level Security context to every handler.
export const POST = withRls(handlePOST);
