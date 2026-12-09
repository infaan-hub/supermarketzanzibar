// GET /api/dashboard/overview - Complete dashboard payload (staff only).

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { badRequest, json } from "@/lib/http";
import { requireExplorer } from "@/lib/auth/request";
import { isAdminRole } from "@/lib/auth/roles";
import { resolveStoreScope } from "@/lib/supermarket-access";
import { getDashboardOverview } from "@/lib/dashboard";
import { isDashboardRange } from "@/lib/dashboard-range";

export const dynamic = "force-dynamic";
export const revalidate = 0;

async function handleGET(request: NextRequest) {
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
  const requestedSupermarketId =
    rawSupermarketId && /^\d+$/.test(rawSupermarketId)
      ? BigInt(rawSupermarketId)
      : undefined;

  // Isolation: store staff are forced to their own supermarket server-side
  // (an unassigned staff account scopes to the impossible id 0, i.e. empty
  // figures); only platform roles may request another store or the
  // all-supermarkets breakdown.
  const scope = resolveStoreScope(guard.user, requestedSupermarketId);
  const supermarketId =
    scope.type === "store"
      ? scope.supermarketId
      : scope.type === "none"
        ? 0n
        : undefined;

  try {
    const overview = await getDashboardOverview(rawRange, supermarketId, {
      includeSupermarketBreakdown:
        isAdminRole(guard.user.role) && !requestedSupermarketId,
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

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
