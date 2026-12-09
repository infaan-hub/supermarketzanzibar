// GET  /api/admin/supermarkets - List registered supermarkets (admin only).
// POST /api/admin/supermarkets - Register a supermarket (admin only).

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, created, json, serverError } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/request";
import { recordAuditLog } from "@/lib/audit";
import { notifyAdmins } from "@/lib/notifications";
import { serializeSupermarket } from "@/services/supermarket.service";

async function handleGET(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  try {
    const search = new URL(request.url).searchParams.get("search")?.trim();

    const supermarkets = await prisma.supermarket.findMany({
      where: search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { location: { contains: search, mode: "insensitive" } },
              { phone: { contains: search } },
            ],
          }
        : undefined,
      orderBy: [{ name: "asc" }],
    });

    const groups = await prisma.user.groupBy({
      by: ["supermarketId", "role"],
      where: {
        supermarketId: { not: null },
        role: { in: ["manager", "marketmaster"] },
        isActive: true,
      },
      _count: { _all: true },
    });
    const counts = new Map<string, number>();
    for (const group of groups) {
      if (group.supermarketId) {
        counts.set(
          `${group.supermarketId.toString()}:${group.role}`,
          group._count._all,
        );
      }
    }

    return json({
      supermarkets: supermarkets.map((supermarket) =>
        serializeSupermarket(supermarket, {
          managers:
            counts.get(`${supermarket.id.toString()}:manager`) ?? 0,
          marketmasters:
            counts.get(`${supermarket.id.toString()}:marketmaster`) ?? 0,
        }),
      ),
    });
  } catch (error) {
    console.error("List supermarkets failed:", error);
    return serverError("Unable to load supermarkets.");
  }
}

async function handlePOST(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  let body: Record<string, unknown>;
  try {
    const raw = await request.json();
    if (!raw || typeof raw !== "object") {
      return badRequest("A JSON body is required.");
    }
    body = raw as Record<string, unknown>;
  } catch {
    return badRequest("A JSON body is required.");
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const location =
    typeof body.location === "string" ? body.location.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";

  if (!name) return badRequest("Supermarket name is required.");
  if (name.length > 255)
    return badRequest("Supermarket name must be 255 characters or fewer.");
  if (!location) return badRequest("Location is required.");
  if (location.length > 255)
    return badRequest("Location must be 255 characters or fewer.");
  if (!phone) return badRequest("Phone number is required.");
  if (phone.length > 20)
    return badRequest("Phone number must be 20 characters or fewer.");

  try {
    const supermarket = await prisma.supermarket.create({
      data: { name, location, phone },
    });

    await recordAuditLog({
      actorId: guard.user.id,
      action: "SUPERMARKET_CREATED",
      entityType: "SUPERMARKET",
      entityId: supermarket.id.toString(),
      summary: `Registered supermarket "${supermarket.name}" (${supermarket.location}).`,
    });

    await notifyAdmins({
      type: "SUPERMARKET_CREATED",
      severity: "info",
      title: "New supermarket registered",
      body: `"${supermarket.name}" (${supermarket.location}) was registered by ${guard.user.fullName || guard.user.username}.`,
      linkPath: "/supermarket",
      entityType: "SUPERMARKET",
      entityId: supermarket.id.toString(),
      supermarketId: supermarket.id,
      excludeUserId: guard.user.id,
    });

    return created(serializeSupermarket(supermarket));
  } catch (error) {
    console.error("Create supermarket failed:", error);
    return serverError("Unable to register supermarket.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const POST = withRls(handlePOST);
