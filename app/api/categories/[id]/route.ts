// PATCH  /api/categories/[id] - Update a category (marketmaster/manager/admin).
// DELETE /api/categories/[id] - Delete a category (marketmaster/manager/admin).

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  badRequest,
  forbidden,
  json,
  notFound,
  serverError,
  validationError,
} from "@/lib/http";
import { requireProductManager } from "@/lib/auth/request";
import { canManageCategory } from "@/lib/supermarket-access";
import { isAdminRole } from "@/lib/auth/roles";
import { notifySupermarketUsers } from "@/lib/notifications";

function parseId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  try {
    return BigInt(raw);
  } catch {
    return null;
  }
}

async function handlePATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireProductManager(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const categoryId = parseId(id);
  if (!categoryId) return badRequest("Invalid category ID.");

  let body: Record<string, unknown>;
  try {
    const raw = await request.json();
    if (!raw || typeof raw !== "object") return badRequest("Invalid JSON body.");
    body = raw as Record<string, unknown>;
  } catch {
    return badRequest("Invalid JSON body.");
  }

  // Isolation: only the owning supermarket's staff (or an admin) may
  // manage this category.
  const existingCategory = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { supermarketId: true, name: true },
  });
  if (!existingCategory) return notFound("Category not found.");
  if (!canManageCategory(guard.user, existingCategory.supermarketId)) {
    return forbidden("This category belongs to another supermarket.");
  }

  const data: Prisma.CategoryUpdateInput = {};
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) return validationError({ name: ["Category name is required."] });
    if (name.length > 200) {
      return validationError({ name: ["Category name must be 200 characters or fewer."] });
    }
    data.name = name;
  }
  if (body.description !== undefined) {
    data.description =
      typeof body.description === "string" ? body.description.trim() : "";
  }

  // Reassignment is admin-only; null makes it a platform category.
  if (body.supermarketId !== undefined) {
    if (!isAdminRole(guard.user.role)) {
      return validationError({
        supermarketId: ["Only an administrator can change the owning supermarket."],
      });
    }
    if (body.supermarketId === null || body.supermarketId === "") {
      data.supermarket = { disconnect: true };
    } else {
      const ownerId = parseId(String(body.supermarketId));
      if (!ownerId) {
        return validationError({ supermarketId: ["Invalid supermarket."] });
      }
      const owner = await prisma.supermarket.findUnique({
        where: { id: ownerId },
        select: { id: true },
      });
      if (!owner) {
        return validationError({ supermarketId: ["Supermarket not found."] });
      }
      data.supermarket = { connect: { id: ownerId } };
    }
  }

  try {
    const updated = await prisma.category.update({
      where: { id: categoryId },
      data,
      include: { _count: { select: { products: true } } },
    });

    // Category change alerts (best-effort): renames and store moves so
    // the affected store's managers/marketmasters are never surprised.
    const actor = guard.user.fullName || guard.user.username;
    const ownerChanged =
      (updated.supermarketId?.toString() ?? null) !==
      (existingCategory.supermarketId?.toString() ?? null);
    const renamed = updated.name !== existingCategory.name;
    if (ownerChanged) {
      if (existingCategory.supermarketId) {
        await notifySupermarketUsers(
          existingCategory.supermarketId,
          ["manager", "marketmaster"],
          {
            type: "CATEGORY_MOVED",
            severity: "warning",
            title: "Category moved away",
            body: `Category "${updated.name}" was moved to another store by ${actor}.`,
            linkPath: "/categories",
            entityType: "CATEGORY",
            entityId: categoryId.toString(),
            excludeUserId: guard.user.id,
          },
        ).catch(() => undefined);
      }
      if (updated.supermarketId) {
        await notifySupermarketUsers(
          updated.supermarketId,
          ["manager", "marketmaster"],
          {
            type: "CATEGORY_MOVED",
            severity: "info",
            title: "Category moved to your store",
            body: `Category "${updated.name}" was moved into your store by ${actor}.`,
            linkPath: "/categories",
            entityType: "CATEGORY",
            entityId: categoryId.toString(),
            excludeUserId: guard.user.id,
          },
        ).catch(() => undefined);
      }
    } else if (renamed && updated.supermarketId) {
      await notifySupermarketUsers(
        updated.supermarketId,
        ["manager", "marketmaster"],
        {
          type: "CATEGORY_UPDATED",
          severity: "info",
          title: "Category renamed",
          body: `Category "${existingCategory.name}" was renamed to "${updated.name}" by ${actor}.`,
          linkPath: "/categories",
          entityType: "CATEGORY",
          entityId: categoryId.toString(),
          excludeUserId: guard.user.id,
        },
      ).catch(() => undefined);
    }

    return json({
      id: updated.id.toString(),
      name: updated.name,
      description: updated.description,
      productCount: updated._count.products,
      supermarketId: updated.supermarketId
        ? updated.supermarketId.toString()
        : null,
      image_available: false,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return notFound("Category not found.");
    }
    console.error("Update category failed:", error);
    return serverError("Unable to update category.");
  }
}

async function handleDELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireProductManager(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const categoryId = parseId(id);
  if (!categoryId) return badRequest("Invalid category ID.");

  try {
    const existingCategory = await prisma.category.findUnique({
      where: { id: categoryId },
      select: { supermarketId: true, name: true },
    });
    if (!existingCategory) return notFound("Category not found.");
    if (!canManageCategory(guard.user, existingCategory.supermarketId)) {
      return forbidden("This category belongs to another supermarket.");
    }

    const affectedProducts = await prisma.product.count({
      where: { categoryId },
    });

    // Detach any products pointing to this category before removing it.
    await prisma.$transaction([
      prisma.product.updateMany({
        where: { categoryId },
        data: { categoryId: null },
      }),
      prisma.category.delete({ where: { id: categoryId } }),
    ]);

    // Deletion alert: detached products become uncategorized, so the
    // owning store's managers/marketmasters must hear about it.
    await notifySupermarketUsers(
      existingCategory.supermarketId,
      ["manager", "marketmaster"],
      {
        type: "CATEGORY_DELETED",
        severity: "warning",
        title: "Category deleted",
        body: `Category "${existingCategory.name}" was deleted by ${guard.user.fullName || guard.user.username}.${affectedProducts > 0 ? ` ${affectedProducts} product(s) are now uncategorized.` : ""}`,
        linkPath: "/categories",
        entityType: "CATEGORY",
        entityId: categoryId.toString(),
        excludeUserId: guard.user.id,
      },
    ).catch(() => undefined);

    return json({ detail: "Category deleted." });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return notFound("Category not found.");
    }
    console.error("Delete category failed:", error);
    return serverError("Unable to delete category.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const PATCH = withRls(handlePATCH);
export const DELETE = withRls(handleDELETE);
