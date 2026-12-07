// GET    /api/admin/supermarkets/[id] - Supermarket detail with staff roster (admin only).
// PATCH  /api/admin/supermarkets/[id] - Update name/location/phone (admin only).
// DELETE /api/admin/supermarkets/[id] - Remove a supermarket with no assigned staff (admin only).

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, conflict, json, notFound, serverError } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/request";
import { recordAuditLog } from "@/lib/audit";
import { notifyAdmins } from "@/lib/notifications";
import {
  countActiveSupermarketUsers,
  serializeSupermarket,
} from "@/services/supermarket.service";

function parseSupermarketId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  const parsed = BigInt(raw);
  return parsed > 0n ? parsed : null;
}

function serializeStaff(user: {
  id: bigint;
  username: string;
  email: string;
  phone: string;
  fullName: string;
  role: string;
  isActive: boolean;
  createdAt: Date;
}) {
  return {
    id: user.id.toString(),
    username: user.username,
    email: user.email,
    phone: user.phone,
    full_name: user.fullName,
    role: user.role,
    is_active: user.isActive,
    createdAt: user.createdAt,
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) return badRequest("Invalid supermarket ID.");

  try {
    const supermarket = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
    });
    if (!supermarket) return notFound("Supermarket not found.");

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
        createdAt: true,
      },
      orderBy: [{ role: "asc" }, { fullName: "asc" }],
    });

    return json({
      supermarket: serializeSupermarket(supermarket, {
        managers: staff.filter(
          (user) => user.role === "manager" && user.isActive,
        ).length,
        marketmasters: staff.filter(
          (user) => user.role === "marketmaster" && user.isActive,
        ).length,
      }),
      managers: staff
        .filter((user) => user.role === "manager")
        .map(serializeStaff),
      marketmasters: staff
        .filter((user) => user.role === "marketmaster")
        .map(serializeStaff),
    });
  } catch (error) {
    console.error("Load supermarket failed:", error);
    return serverError("Unable to load supermarket.");
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) return badRequest("Invalid supermarket ID.");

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

  const data: { name?: string; location?: string; phone?: string } = {};
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) return badRequest("Supermarket name cannot be empty.");
    data.name = name;
  }
  if (body.location !== undefined) {
    const location =
      typeof body.location === "string" ? body.location.trim() : "";
    if (!location) return badRequest("Location cannot be empty.");
    data.location = location;
  }
  if (body.phone !== undefined) {
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    if (!phone) return badRequest("Phone number cannot be empty.");
    if (phone.length > 20)
      return badRequest("Phone number must be 20 characters or fewer.");
    data.phone = phone;
  }

  try {
    const updated = await prisma.supermarket.update({
      where: { id: supermarketId },
      data,
    });

    await recordAuditLog({
      actorId: guard.user.id,
      action: "SUPERMARKET_UPDATED",
      entityType: "SUPERMARKET",
      entityId: updated.id.toString(),
      summary: `Updated supermarket "${updated.name}".`,
    });

    return json(
      serializeSupermarket(updated, {
        managers: await countActiveSupermarketUsers(supermarketId, "manager"),
        marketmasters: await countActiveSupermarketUsers(
          supermarketId,
          "marketmaster",
        ),
      }),
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("Record to update not found")
    ) {
      return notFound("Supermarket not found.");
    }
    console.error("Update supermarket failed:", error);
    return serverError("Unable to update supermarket.");
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) return badRequest("Invalid supermarket ID.");

  try {
    const supermarket = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
      select: { id: true, name: true },
    });
    if (!supermarket) return notFound("Supermarket not found.");

    const assigned = await prisma.user.count({
      where: { supermarketId },
    });
    if (assigned > 0) {
      return conflict(
        "This supermarket still has assigned staff accounts. Unassign or delete them first.",
      );
    }

    await prisma.supermarket.delete({ where: { id: supermarketId } });

    await recordAuditLog({
      actorId: guard.user.id,
      action: "SUPERMARKET_DELETED",
      entityType: "SUPERMARKET",
      entityId: supermarket.id.toString(),
      summary: `Removed supermarket "${supermarket.name}".`,
    });

    await notifyAdmins({
      type: "SUPERMARKET_DELETED",
      severity: "warning",
      title: "Supermarket removed",
      body: `"${supermarket.name}" was removed by ${guard.user.fullName || guard.user.username}.`,
      linkPath: "/supermarket",
      entityType: "SUPERMARKET",
      entityId: supermarket.id.toString(),
      excludeUserId: guard.user.id,
    });

    return json({ detail: `Supermarket "${supermarket.name}" removed.` });
  } catch (error) {
    console.error("Delete supermarket failed:", error);
    return serverError("Unable to remove supermarket.");
  }
}
