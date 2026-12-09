// GET /api/stock/movements/staff - Managers/marketmasters available for
// the stock-movement ledger's staff filter. Store staff are forced to
// their own supermarket; admins may scope with ?supermarketId=.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { json, serverError } from "@/lib/http";
import { requireStaff } from "@/lib/auth/request";
import { resolveStoreScope } from "@/lib/supermarket-access";

export const dynamic = "force-dynamic";

async function handleGET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  try {
    const supermarketParam = new URL(request.url).searchParams
      .get("supermarketId")
      ?.trim();
    const requestedSupermarketId =
      supermarketParam && /^\d+$/.test(supermarketParam)
        ? BigInt(supermarketParam)
        : undefined;
    const scope = resolveStoreScope(guard.user, requestedSupermarketId);

    if (scope.type === "none") {
      return json({ staff: [] });
    }

    const where: Prisma.UserWhereInput = {
      role: { in: ["manager", "marketmaster"] },
    };
    if (scope.type === "store") {
      where.supermarketId = scope.supermarketId;
    }

    const staff = await prisma.user.findMany({
      where,
      select: {
        id: true,
        fullName: true,
        username: true,
        role: true,
        supermarketId: true,
        supermarket: { select: { name: true } },
      },
      orderBy: [{ role: "asc" }, { fullName: "asc" }],
    });

    return json({
      staff: staff.map((user) => ({
        id: user.id.toString(),
        name: user.fullName || user.username,
        username: user.username,
        role: user.role,
        supermarketId: user.supermarketId
          ? user.supermarketId.toString()
          : null,
        supermarketName: user.supermarket?.name ?? null,
      })),
    });
  } catch (error) {
    console.error("List movement staff failed:", error);
    return serverError();
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
