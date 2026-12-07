// GET /api/push/status - Web Push availability + this user's subscription
//                        state (with the public VAPID key when enabled).

import type { NextRequest } from "next/server";
import { json } from "@/lib/http";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/auth/request";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  const enabled = env.webPushEnabled;
  let subscribed = false;
  if (enabled) {
    try {
      const existing = await prisma.pushSubscription.findFirst({
        where: { userId: guard.user.id },
        select: { id: true },
      });
      subscribed = Boolean(existing);
    } catch {
      subscribed = false;
    }
  }

  return json(
    {
      enabled,
      publicKey: enabled ? env.vapidPublicKey : null,
      subscribed,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
