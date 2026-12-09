// GET  /api/notifications/test - Whether test notifications are enabled
//                                by NOTIFICATION_TEST_ENABLED (admin only).
// POST /api/notifications/test - Send a test bell notification to every
//                                active account (all devices). Admin only
//                                and only when the env flag is enabled.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { forbidden, json, serverError } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/request";
import { notifyUsers } from "@/lib/notifications";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

async function handleGET(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  return json(
    { enabled: env.notificationTestEnabled },
    { headers: { "Cache-Control": "no-store" } },
  );
}

async function handlePOST(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  if (!env.notificationTestEnabled) {
    return forbidden(
      "Test notifications are disabled. Set NOTIFICATION_TEST_ENABLED=true in the environment to enable them.",
    );
  }

  try {
    const recipients = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true },
    });

    const pushSent = await notifyUsers(
      recipients.map((user) => user.id),
      {
        type: "TEST_NOTIFICATION",
        severity: "info",
        title: "Test notification",
        body: `This is a test device notification sent by ${guard.user.fullName || guard.user.username}. If you can see this, notifications are working.`,
        linkPath: null,
      },
    );

    return json({ ok: true, recipients: recipients.length, pushSent });
  } catch (error) {
    console.error("Send test notification failed:", error);
    return serverError("Unable to send test notification.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const POST = withRls(handlePOST);
