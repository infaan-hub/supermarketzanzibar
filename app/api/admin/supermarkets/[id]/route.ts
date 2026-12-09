// GET    /api/admin/supermarkets/[id] - Supermarket detail with staff roster (admin only).
// PATCH  /api/admin/supermarkets/[id] - Update name/location/phone (admin only).
// DELETE /api/admin/supermarkets/[id] - Delete a supermarket and everything in it (admin only).

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, json, notFound, serverError } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/request";
import { recordAuditLog } from "@/lib/audit";
import { notifyAdmins, notifySupermarketUsers } from "@/lib/notifications";
import { effectiveSubscriptionEnd } from "@/lib/subscription";
import { formatBusinessDateTime } from "@/lib/format";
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

async function handleGET(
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

async function handlePATCH(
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

  const data: {
    name?: string;
    location?: string;
    phone?: string;
    subscriptionStartAt?: Date | null;
    subscriptionEndAt?: Date | null;
    subscriptionBonusDays?: number;
  } = {};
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

  // Staff subscription window: null dates clear it (unrestricted), bonus
  // days extend the effective end. Validated against the resulting window.
  const current = await prisma.supermarket.findUnique({
    where: { id: supermarketId },
    select: {
      subscriptionStartAt: true,
      subscriptionEndAt: true,
      subscriptionBonusDays: true,
    },
  });
  if (!current) return notFound("Supermarket not found.");

  let subscriptionStart = current.subscriptionStartAt;
  let subscriptionEnd = current.subscriptionEndAt;
  let subscriptionBonusDays = current.subscriptionBonusDays;
  let subscriptionTouched = false;

  if (body.subscriptionStartAt !== undefined) {
    subscriptionTouched = true;
    if (body.subscriptionStartAt === null) {
      subscriptionStart = null;
    } else {
      const parsed = new Date(String(body.subscriptionStartAt));
      if (Number.isNaN(parsed.getTime())) {
        return badRequest("Subscription start date is invalid.");
      }
      subscriptionStart = parsed;
    }
    data.subscriptionStartAt = subscriptionStart;
  }
  if (body.subscriptionEndAt !== undefined) {
    subscriptionTouched = true;
    if (body.subscriptionEndAt === null) {
      subscriptionEnd = null;
    } else {
      const parsed = new Date(String(body.subscriptionEndAt));
      if (Number.isNaN(parsed.getTime())) {
        return badRequest("Subscription end date is invalid.");
      }
      subscriptionEnd = parsed;
    }
    data.subscriptionEndAt = subscriptionEnd;
  }
  if (body.subscriptionBonusDays !== undefined) {
    subscriptionTouched = true;
    if (body.subscriptionBonusDays === null) {
      subscriptionBonusDays = 0;
    } else {
      const parsed = Number(body.subscriptionBonusDays);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 3650) {
        return badRequest(
          "Bonus days must be a whole number between 0 and 3650.",
        );
      }
      subscriptionBonusDays = parsed;
    }
    data.subscriptionBonusDays = subscriptionBonusDays;
  }
  if (
    subscriptionTouched &&
    subscriptionStart &&
    subscriptionEnd &&
    subscriptionEnd.getTime() <= subscriptionStart.getTime()
  ) {
    return badRequest("Subscription end date must be after the start date.");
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
      summary: subscriptionTouched
        ? `Updated supermarket "${updated.name}" subscription (start ${subscriptionStart ? subscriptionStart.toISOString().slice(0, 16).replace("T", " ") : "not set"}, end ${subscriptionEnd ? subscriptionEnd.toISOString().slice(0, 16).replace("T", " ") : "not set"}, bonus ${subscriptionBonusDays} day(s)).`
        : `Updated supermarket "${updated.name}".`,
    });

    // Subscription-change alert: when the window actually changed, tell
    // the store's managers/marketmasters their new access dates (saving
    // the same window again does not re-alert).
    const sameInstant = (a: Date | null, b: Date | null) =>
      a === null && b === null
        ? true
        : a !== null && b !== null && a.getTime() === b.getTime();
    const windowChanged =
      subscriptionTouched &&
      (!sameInstant(subscriptionStart, current.subscriptionStartAt) ||
        !sameInstant(subscriptionEnd, current.subscriptionEndAt) ||
        subscriptionBonusDays !== current.subscriptionBonusDays);
    if (windowChanged) {
      const effectiveEnd = effectiveSubscriptionEnd(
        subscriptionEnd,
        subscriptionBonusDays,
      );
      const actor = guard.user.fullName || guard.user.username;
      const body = effectiveEnd
        ? `Your "${updated.name}" subscription was updated by ${actor}. Access ends on ${formatBusinessDateTime(effectiveEnd)}${subscriptionBonusDays > 0 ? ` (including ${subscriptionBonusDays} bonus day(s))` : ""}.${subscriptionStart && subscriptionStart.getTime() > Date.now() ? ` Access starts on ${formatBusinessDateTime(subscriptionStart)}.` : ""}`
        : `Your "${updated.name}" subscription window was updated by ${actor}. No end date is set — contact your administrator to subscribe before signing in.`;
      await notifySupermarketUsers(
        supermarketId,
        ["manager", "marketmaster"],
        {
          type: "SUBSCRIPTION_UPDATED",
          severity:
            !effectiveEnd || effectiveEnd.getTime() <= Date.now()
              ? "warning"
              : "info",
          title: "Subscription updated",
          body,
          linkPath: `/login/${supermarketId.toString()}`,
          entityType: "SUPERMARKET",
          entityId: supermarketId.toString(),
          excludeUserId: guard.user.id,
        },
      ).catch(() => undefined);
    }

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

async function handleDELETE(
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

    // Delete the store and everything in it, children first so every
    // foreign key is satisfied: stock movements and barcodes reference
    // sale items/products, sales reference the cashier, payments and sale
    // items reference sales, and products reference categories. Runs in
    // the request transaction (all policies above allow admins).
    const counts = await prisma.$transaction(async (tx) => {
      const staff = await tx.user.findMany({
        where: { supermarketId },
        select: { id: true },
      });
      // Never delete the acting admin, even if data somehow assigned them.
      const staffIds = staff
        .map((user) => user.id)
        .filter((id) => id !== guard.user.id);

      const storeProducts = await tx.product.findMany({
        where: { supermarketId },
        select: { id: true },
      });
      const productIds = storeProducts.map((product) => product.id);

      const storeSales = await tx.sale.findMany({
        where: {
          OR: [
            { userId: { in: staffIds } },
            { assignedDriverId: { in: staffIds } },
            { items: { some: { productId: { in: productIds } } } },
          ],
        },
        select: { id: true },
      });
      const saleIds = storeSales.map((sale) => sale.id);

      const storeSaleItems = await tx.saleItem.findMany({
        where: { saleId: { in: saleIds } },
        select: { id: true },
      });
      const saleItemIds = storeSaleItems.map((item) => item.id);

      const deleted = {
        staff: 0,
        products: 0,
        categories: 0,
        sales: 0,
      };

      await tx.stockMovement.deleteMany({
        where: {
          OR: [
            { productId: { in: productIds } },
            { performedById: { in: staffIds } },
            { saleItemId: { in: saleItemIds } },
          ],
        },
      });
      await tx.productBarcode.deleteMany({
        where: {
          OR: [
            { productId: { in: productIds } },
            { saleId: { in: saleIds } },
          ],
        },
      });
      await tx.payment.deleteMany({
        where: { saleId: { in: saleIds } },
      });
      await tx.saleItem.deleteMany({
        where: { id: { in: saleItemIds } },
      });
      deleted.sales = (
        await tx.sale.deleteMany({ where: { id: { in: saleIds } } })
      ).count;
      deleted.products = (
        await tx.product.deleteMany({
          where: { supermarketId },
        })
      ).count;
      deleted.categories = (
        await tx.category.deleteMany({
          where: { supermarketId },
        })
      ).count;
      await tx.notification.deleteMany({
        where: {
          OR: [
            { supermarketId },
            { recipientId: { in: staffIds } },
          ],
        },
      });
      await tx.pushSubscription.deleteMany({
        where: { userId: { in: staffIds } },
      });
      await tx.refreshToken.deleteMany({
        where: { userId: { in: staffIds } },
      });
      await tx.auditLog.deleteMany({
        where: { actorId: { in: staffIds } },
      });
      deleted.staff = (
        await tx.user.deleteMany({
          where: { id: { in: staffIds } },
        })
      ).count;

      await tx.supermarket.delete({ where: { id: supermarketId } });
      return deleted;
    });

    const summary = `Deleted supermarket "${supermarket.name}" with everything in it (${counts.staff} staff account(s), ${counts.products} product(s), ${counts.categories} categor${counts.categories === 1 ? "y" : "ies"}, ${counts.sales} sale(s)).`;

    await recordAuditLog({
      actorId: guard.user.id,
      action: "SUPERMARKET_DELETED",
      entityType: "SUPERMARKET",
      entityId: supermarket.id.toString(),
      summary,
    });

    await notifyAdmins({
      type: "SUPERMARKET_DELETED",
      severity: "warning",
      title: "Supermarket deleted",
      body: `${summary} Removed by ${guard.user.fullName || guard.user.username}.`,
      linkPath: "/admin/store",
      entityType: "SUPERMARKET",
      entityId: supermarket.id.toString(),
      excludeUserId: guard.user.id,
    });

    return json({ detail: summary });
  } catch (error) {
    console.error("Delete supermarket failed:", error);
    return serverError("Unable to delete supermarket.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const PATCH = withRls(handlePATCH);
export const DELETE = withRls(handleDELETE);
