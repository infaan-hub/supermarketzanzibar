// GET /api/settings - System & store diagnostics for the Settings screen.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { json } from "@/lib/http";
import { requireStaff } from "@/lib/auth/request";
import { env } from "@/lib/env";
import { BUSINESS_TIME_ZONE } from "@/lib/timezone";
import { LOW_STOCK_THRESHOLD, REORDER_LEVEL } from "@/lib/inventory";

export const dynamic = "force-dynamic";

async function handleGET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  let databaseConnected = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    databaseConnected = true;
  } catch {
    databaseConnected = false;
  }

  return json({
    timeZone: BUSINESS_TIME_ZONE,
    smtpConfigured: env.smtpConfigured,
    nodeEnv: env.nodeEnv,
    defaultLowStockThreshold: LOW_STOCK_THRESHOLD,
    defaultReorderLevel: REORDER_LEVEL,
    databaseConnected,
  });
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
