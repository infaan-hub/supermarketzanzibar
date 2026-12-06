// POST /api/categories/seed-routes - Create the 18 shelf-aligned categories.
//
// Idempotent: only categories whose names (or aliases) are not already present
// are inserted. Used by the Categories page so managers do not have to type the
// 18 canonical names by hand before product auto-routing can work.

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { json, serverError, validationError } from "@/lib/http";
import { requireProductManager } from "@/lib/auth/request";
import {
  isStoreStaffRole,
  ownSupermarketId,
} from "@/lib/supermarket-access";
import {
  PRODUCT_CATEGORY_ROUTES,
  categoryRouteDescription,
  planCategoryRouteSeeding,
} from "@/lib/product-category-routing";

export async function POST(request: NextRequest) {
  const guard = await requireProductManager(request);
  if (!guard.ok) return guard.response;

  // Owner scope: staff seed under their own supermarket; admins seed
  // platform categories unless a supermarket id is passed.
  let ownerId: bigint | null = null;
  if (isStoreStaffRole(guard.user.role)) {
    const own = ownSupermarketId(guard.user);
    if (!own) {
      return validationError({
        supermarketId: [
          "Your account is not assigned to a supermarket, so you cannot seed categories.",
        ],
      });
    }
    ownerId = own;
  } else {
    const body = (await request.json().catch(() => null)) as {
      supermarketId?: unknown;
    } | null;
    if (
      body?.supermarketId !== undefined &&
      body.supermarketId !== null &&
      body.supermarketId !== ""
    ) {
      try {
        ownerId = BigInt(String(body.supermarketId));
      } catch {
        return validationError({
          supermarketId: ["Supermarket must be a numeric id."],
        });
      }
      if (ownerId <= 0n) {
        return validationError({
          supermarketId: ["Supermarket must be a numeric id."],
        });
      }
      const supermarket = await prisma.supermarket.findUnique({
        where: { id: ownerId },
        select: { id: true },
      });
      if (!supermarket) {
        return validationError({ supermarketId: ["Supermarket not found."] });
      }
    }
  }

  try {
    const existing = await prisma.category.findMany({
      where: { supermarketId: ownerId },
      select: { name: true },
    });
    const plan = planCategoryRouteSeeding(existing.map((c) => c.name));

    const created: string[] = [];
    for (const route of plan.missing) {
      // Re-check right before inserting so two managers opening the page at the
      // same time cannot create duplicate rows for the same route.
      const duplicate = await prisma.category.findFirst({
        where: {
          name: { equals: route.category, mode: "insensitive" },
          supermarketId: ownerId,
        },
        select: { id: true },
      });
      if (duplicate) continue;

      const category = await prisma.category.create({
        data: {
          name: route.category,
          description: categoryRouteDescription(route),
          supermarketId: ownerId,
        },
        select: { name: true },
      });
      created.push(category.name);
    }

    return json({
      total: PRODUCT_CATEGORY_ROUTES.length,
      created,
      createdCount: created.length,
      alreadyExisted: plan.covered.length,
    });
  } catch (error) {
    console.error("Seed shelf-aligned categories failed:", error);
    return serverError("Unable to create shelf-aligned categories.");
  }
}
