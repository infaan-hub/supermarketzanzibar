// POST /api/push/unsubscribe - Remove this device's Web Push subscription.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { badRequest, json, serverError } from "@/lib/http";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/auth/request";

export const dynamic = "force-dynamic";

async function handlePOST(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  const body = (await request.json().catch(() => null)) as {
    endpoint?: unknown;
  } | null;
  const endpoint =
    typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
  if (!endpoint) return badRequest("An endpoint is required.");

  try {
    await prisma.pushSubscription.deleteMany({
      where: { endpoint, userId: guard.user.id },
    });
    return json({ ok: true, subscribed: false });
  } catch (error) {
    console.error("Push unsubscribe failed:", error);
    return serverError("Unable to unsubscribe this device.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const POST = withRls(handlePOST);
