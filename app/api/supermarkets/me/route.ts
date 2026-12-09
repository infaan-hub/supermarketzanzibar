// GET   /api/supermarkets/me - The supermarket assigned to the signed-in user
//        (managers/marketmasters), used to brand POS pages, receipts, and labels.
// PATCH /api/supermarkets/me - Manager of the assigned store updates the
//        store account details they own: phone and location. The store name
//        is read-only here (admin-only). Any actual change is audit-logged
//        and notified to all administrators.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import {
  badRequest,
  forbidden,
  json,
  notFound,
  serverError,
  validationError,
} from "@/lib/http";
import { requireRoles, requireStaff } from "@/lib/auth/request";
import { recordAuditLog } from "@/lib/audit";
import { notifyAdmins } from "@/lib/notifications";
import { serializeSupermarket } from "@/services/supermarket.service";

async function handleGET(request: NextRequest) {
  const guard = await requireStaff(request);
  if (!guard.ok) return guard.response;

  try {
    const user = await prisma.user.findUnique({
      where: { id: guard.user.id },
      include: { supermarket: true },
    });

    if (!user?.supermarket) {
      return notFound("No supermarket assigned to this account.");
    }

    return json({ supermarket: serializeSupermarket(user.supermarket) });
  } catch (error) {
    console.error("Load assigned supermarket failed:", error);
    return serverError("Unable to load your supermarket.");
  }
}

async function handlePATCH(request: NextRequest) {
  const guard = await requireRoles(
    request,
    ["manager"],
    "Only a store manager can update these store details.",
  );
  if (!guard.ok) return guard.response;

  const supermarketId = guard.user.supermarketId;
  if (!supermarketId) {
    return forbidden("Your account is not assigned to a store.");
  }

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

  let phone: string | undefined;
  if (body.phone !== undefined) {
    phone = typeof body.phone === "string" ? body.phone.trim() : "";
    if (!phone) {
      return validationError({ phone: ["Store phone number is required."] });
    }
    if (phone.length > 20) {
      return validationError({
        phone: ["Phone number must be 20 characters or fewer."],
      });
    }
  }

  let location: string | undefined;
  if (body.location !== undefined) {
    location = typeof body.location === "string" ? body.location.trim() : "";
    if (!location) {
      return validationError({ location: ["Store location is required."] });
    }
    if (location.length > 255) {
      return validationError({
        location: ["Location must be 255 characters or fewer."],
      });
    }
  }

  try {
    const current = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
    });
    if (!current) {
      return notFound("No supermarket assigned to this account.");
    }

    // The store name is read-only for managers (technically visible but
    // not changeable); only an administrator may rename a store.
    if (body.name !== undefined) {
      const requestedName =
        typeof body.name === "string" ? body.name.trim() : "";
      if (requestedName !== current.name) {
        return validationError({
          name: ["The store name can only be changed by an administrator."],
        });
      }
    }

    const changes: string[] = [];
    const data: { phone?: string; location?: string } = {};
    if (phone !== undefined && phone !== current.phone) {
      data.phone = phone;
      changes.push(`phone changed from "${current.phone}" to "${phone}"`);
    }
    if (location !== undefined && location !== current.location) {
      data.location = location;
      changes.push(
        `location changed from "${current.location}" to "${location}"`,
      );
    }

    if (changes.length === 0) {
      return json({ supermarket: serializeSupermarket(current) });
    }

    const updated = await prisma.supermarket.update({
      where: { id: supermarketId },
      data,
    });

    const actor = guard.user.fullName || guard.user.username;
    await recordAuditLog({
      actorId: guard.user.id,
      action: "STORE_DETAILS_UPDATED",
      entityType: "SUPERMARKET",
      entityId: updated.id.toString(),
      summary: `Manager ${actor} updated store "${updated.name}": ${changes.join("; ")}.`,
    });

    // Any store-detail change by a manager goes to the administrators.
    await notifyAdmins({
      type: "STORE_DETAILS_UPDATED",
      severity: "info",
      title: "Store details changed by manager",
      body: `"${updated.name}": ${changes.join("; ")} (by ${actor}).`,
      linkPath: `/admin/store/${updated.id.toString()}`,
      entityType: "SUPERMARKET",
      entityId: updated.id.toString(),
      supermarketId: updated.id,
      excludeUserId: guard.user.id,
    }).catch(() => undefined);

    return json({ supermarket: serializeSupermarket(updated) });
  } catch (error) {
    console.error("Update assigned supermarket failed:", error);
    return serverError("Unable to update your store details.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const PATCH = withRls(handlePATCH);
