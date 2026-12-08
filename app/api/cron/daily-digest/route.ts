// GET /api/cron/daily-digest - Vercel Cron (daily 00:05 Africa/Dar_es_Salaam,
// i.e. 21:05 UTC) that sends the previous-day sales digest and the daily
// low-stock summary to every active store manager/marketmaster, plus the
// ended-subscription alerts and (on Mondays) the weekly digest to admins,
// via the notification inbox + Web Push. Protected by CRON_SECRET: Vercel
// automatically sends `Authorization: Bearer <CRON_SECRET>` when the env
// var is set. The lazy sign-in/notifications sweeps remain as fallback.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import {
  sweepDailyLowStockDigest,
  sweepDailySalesDigest,
  sweepEndedSubscriptionAdminAlerts,
  sweepWeeklyAdminDigest,
} from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = env.cronSecret;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const staff = await prisma.user.findMany({
    where: {
      role: { in: ["manager", "marketmaster"] },
      isActive: true,
      supermarketId: { not: null },
    },
    select: { id: true, role: true, supermarketId: true },
  });

  let processed = 0;
  for (const member of staff) {
    await sweepDailySalesDigest(member).catch(() => undefined);
    await sweepDailyLowStockDigest(member).catch(() => undefined);
    processed += 1;
  }

  const admins = await prisma.user.findMany({
    where: { role: "admin", isActive: true },
    select: { id: true, role: true },
  });

  for (const admin of admins) {
    await sweepEndedSubscriptionAdminAlerts(admin).catch(() => undefined);
    await sweepWeeklyAdminDigest(admin).catch(() => undefined);
  }

  return NextResponse.json({
    ok: true,
    staff: processed,
    admins: admins.length,
  });
}
