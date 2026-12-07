// GET /api/cron/daily-digest - Vercel Cron (daily 00:05 Africa/Dar_es_Salaam,
// i.e. 21:05 UTC) that sends the previous-day sales digest to every active
// manager via the notification inbox + Web Push. Protected by CRON_SECRET:
// Vercel automatically sends `Authorization: Bearer <CRON_SECRET>` when the
// env var is set. The lazy sign-in/notifications sweep remains as fallback.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { sweepDailySalesDigest } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = env.cronSecret;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const managers = await prisma.user.findMany({
    where: {
      role: "manager",
      isActive: true,
      supermarketId: { not: null },
    },
    select: { id: true, role: true, supermarketId: true },
  });

  let processed = 0;
  for (const manager of managers) {
    await sweepDailySalesDigest(manager).catch(() => undefined);
    processed += 1;
  }

  return NextResponse.json({ ok: true, managers: processed });
}
