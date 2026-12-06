// GET /api/dashboard/overview - Complete dashboard payload (staff only).

import type { NextRequest } from "next/server";
import { badRequest, json } from "@/lib/http";
import { requireExplorer } from "@/lib/auth/request";
import { isAdminRole } from "@/lib/auth/roles";
import { getDashboardOverview } from "@/lib/dashboard";
import { isDashboardRange } from "@/lib/dashboard-range";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const guard = await requireExplorer(request);
  if (!guard.ok) return guard.response;

  const rawRange = request.nextUrl.searchParams.get("range") ?? "today";
  if (!isDashboardRange(rawRange)) {
    return badRequest(
      'range must be one of "today", "week", "month" or "year".',
    );
  }
  const rawSupermarketId =
    request.nextUrl.searchParams.get("supermarketId")?.trim();
  const supermarketId =
    rawSupermarketId && /^\d+$/.test(rawSupermarketId)
      ? BigInt(rawSupermarketId)
      : undefined;

  try {
    const overview = await getDashboardOverview(rawRange, supermarketId, {
      includeSupermarketBreakdown:
        isAdminRole(guard.user.role) && !supermarketId,
    });
    return json(overview, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Dashboard overview failed:", error);
    return json(
      { detail: "An unexpected error occurred." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
