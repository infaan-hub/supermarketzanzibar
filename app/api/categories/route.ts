// GET  /api/categories - List categories with product counts.
// POST /api/categories - Create a new category (marketmaster/manager/admin).
//
// Categories belong to exactly one supermarket; there are no shared
// platform categories. Store staff create and see only their own
// supermarket's categories; admins assign each new category to a
// supermarket (the `/admin/management/:id/category` area passes the id).

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { badRequest, created, json, serverError, validationError } from "@/lib/http";
import { requireExplorer, requireProductManager } from "@/lib/auth/request";
import {
  categoryListWhere,
  isStoreStaffRole,
  ownSupermarketId,
} from "@/lib/supermarket-access";
import { notifySupermarketUsers } from "@/lib/notifications";

async function handleGET(request: NextRequest) {
  const guard = await requireExplorer(request);
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim();
    const supermarketParam = searchParams.get("supermarketId")?.trim();
    const take = searchParams.get("take");
    const page = searchParams.get("page");

    const exactSupermarketId =
      supermarketParam && /^\d+$/.test(supermarketParam)
        ? BigInt(supermarketParam)
        : undefined;
    const scopeWhere = categoryListWhere(guard.user, exactSupermarketId);

    const where: Prisma.CategoryWhereInput = {};
    if (Object.keys(scopeWhere).length > 0) {
      where.AND = [scopeWhere];
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
      ];
    }

    const takeNum = take ? Math.min(Math.max(Number(take), 1), 100) : 50;
    const pageNum = page ? Math.max(Number(page), 1) : 1;

    const [categories, total] = await Promise.all([
      prisma.category.findMany({
        where,
        include: { _count: { select: { products: true } } },
        take: takeNum,
        skip: pageNum > 1 ? (pageNum - 1) * takeNum : undefined,
        orderBy: { name: "asc" },
      }),
      prisma.category.count({ where }),
    ]);

    return json({
      categories: categories.map((c) => ({
        id: c.id.toString(),
        name: c.name,
        description: c.description,
        productCount: c._count.products,
        supermarketId: c.supermarketId ? c.supermarketId.toString() : null,
        image_available: false,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
      pagination: {
        page: pageNum,
        take: takeNum,
        total,
        pages: Math.max(1, Math.ceil(total / takeNum)),
      },
    });
  } catch (error) {
    console.error("List categories failed:", error);
    return serverError();
  }
}

async function handlePOST(request: NextRequest) {
  const guard = await requireProductManager(request);
  if (!guard.ok) return guard.response;

  let body: Record<string, unknown>;
  try {
    const raw = await request.json();
    if (!raw || typeof raw !== "object") return badRequest("A JSON body is required.");
    body = raw as Record<string, unknown>;
  } catch {
    return badRequest("A JSON body is required.");
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description =
    typeof body.description === "string" ? body.description.trim() : "";

  if (!name) return validationError({ name: ["Category name is required."] });
  if (name.length > 200) {
    return validationError({ name: ["Category name must be 200 characters or fewer."] });
  }

  // Owning supermarket: staff always create under their own store; admins
  // must assign the category to a supermarket (no shared categories).
  let explicitSupermarketId: bigint | null = null;
  if (
    body.supermarketId !== undefined &&
    body.supermarketId !== null &&
    body.supermarketId !== ""
  ) {
    try {
      explicitSupermarketId = BigInt(String(body.supermarketId));
    } catch {
      return validationError({
        supermarketId: ["Supermarket must be a numeric id."],
      });
    }
    if (explicitSupermarketId <= 0n) {
      return validationError({
        supermarketId: ["Supermarket must be a numeric id."],
      });
    }
  }

  let supermarketId: bigint;
  if (isStoreStaffRole(guard.user.role)) {
    const own = ownSupermarketId(guard.user);
    if (!own) {
      return validationError({
        supermarketId: [
          "Your account is not assigned to a supermarket, so you cannot create categories.",
        ],
      });
    }
    if (explicitSupermarketId && explicitSupermarketId !== own) {
      return validationError({
        supermarketId: [
          "Categories can only be created under your own supermarket.",
        ],
      });
    }
    supermarketId = own;
  } else {
    if (!explicitSupermarketId) {
      return validationError({
        supermarketId: ["Select a supermarket for this category."],
      });
    }
    supermarketId = explicitSupermarketId;
  }

  try {
    const supermarket = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
      select: { id: true },
    });
    if (!supermarket) {
      return validationError({ supermarketId: ["Supermarket not found."] });
    }

    const category = await prisma.category.create({
      data: { name, description, supermarketId },
    });

    await notifySupermarketUsers(supermarketId, ["manager", "marketmaster"], {
      type: "CATEGORY_CREATED",
      severity: "info",
      title: "Category created",
      body: `Category "${category.name}" was created by ${guard.user.fullName || guard.user.username}.`,
      linkPath: "/categories",
      entityType: "CATEGORY",
      entityId: category.id.toString(),
      excludeUserId: guard.user.id,
    }).catch(() => undefined);

    return created({
      id: category.id.toString(),
      name: category.name,
      description: category.description,
      productCount: 0,
      supermarketId: category.supermarketId
        ? category.supermarketId.toString()
        : null,
      image_available: false,
      createdAt: category.createdAt,
      updatedAt: category.updatedAt,
    });
  } catch (error) {
    console.error("Create category failed:", error);
    return serverError("Unable to create category.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
export const POST = withRls(handlePOST);
