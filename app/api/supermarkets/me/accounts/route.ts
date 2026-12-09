// GET /api/supermarkets/me/accounts - The manager/marketmaster accounts
// assigned to the signed-in manager's own store (read-only team list for
// the manager settings page). Manager role only; strictly own-store scoped.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { forbidden, json, serverError } from "@/lib/http";
import { requireRoles } from "@/lib/auth/request";

async function handleGET(request: NextRequest) {
  const guard = await requireRoles(
    request,
    ["manager"],
    "Only a store manager can view these store accounts.",
  );
  if (!guard.ok) return guard.response;

  const supermarketId = guard.user.supermarketId;
  if (!supermarketId) {
    return forbidden("Your account is not assigned to a store.");
  }

  try {
    const staff = await prisma.user.findMany({
      where: {
        supermarketId,
        role: { in: ["manager", "marketmaster"] },
      },
      select: {
        id: true,
        username: true,
        email: true,
        phone: true,
        fullName: true,
        role: true,
        isActive: true,
        lastLogin: true,
        createdAt: true,
      },
      orderBy: [{ role: "asc" }, { fullName: "asc" }],
    });

    const serialize = (user: (typeof staff)[number]) => ({
      id: user.id.toString(),
      username: user.username,
      email: user.email,
      phone: user.phone,
      full_name: user.fullName,
      role: user.role,
      is_active: user.isActive,
      last_login: user.lastLogin ? user.lastLogin.toISOString() : null,
      createdAt: user.createdAt.toISOString(),
      is_current_user: user.id.toString() === guard.user.id.toString(),
    });

    return json({
      supermarketId: supermarketId.toString(),
      managers: staff.filter((u) => u.role === "manager").map(serialize),
      marketmasters: staff
        .filter((u) => u.role === "marketmaster")
        .map(serialize),
    });
  } catch (error) {
    console.error("Load store accounts failed:", error);
    return serverError("Unable to load your store accounts.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
