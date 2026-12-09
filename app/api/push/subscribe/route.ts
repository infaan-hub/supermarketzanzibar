// POST /api/push/subscribe - Register (or refresh) this device's Web Push
// subscription for the signed-in user.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { badRequest, json, serverError } from "@/lib/http";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/auth/request";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

async function handlePOST(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  if (!env.webPushEnabled) {
    return json(
      { detail: "Web Push is not configured on this server." },
      { status: 503 },
    );
  }

  const body = (await request.json().catch(() => null)) as {
    subscription?: {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    };
  } | null;
  const endpoint =
    typeof body?.subscription?.endpoint === "string"
      ? body.subscription.endpoint.trim()
      : "";
  const p256dh =
    typeof body?.subscription?.keys?.p256dh === "string"
      ? body.subscription.keys.p256dh.trim()
      : "";
  const auth =
    typeof body?.subscription?.keys?.auth === "string"
      ? body.subscription.keys.auth.trim()
      : "";

  if (!endpoint || !p256dh || !auth) {
    return badRequest("A valid push subscription is required.");
  }

  try {
    const userAgent = (request.headers.get("user-agent") ?? "").slice(0, 512);
    await prisma.pushSubscription.upsert({
      where: { endpoint },
      update: {
        userId: guard.user.id,
        p256dh,
        auth,
        userAgent: userAgent || null,
      },
      create: {
        userId: guard.user.id,
        endpoint,
        p256dh,
        auth,
        userAgent: userAgent || null,
      },
    });
    return json({ ok: true, subscribed: true });
  } catch (error) {
    console.error("Push subscribe failed:", error);
    return serverError("Unable to subscribe this device.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const POST = withRls(handlePOST);
