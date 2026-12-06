// PATCH  /api/categories/[id] - Update a category (marketmaster/manager/admin).
// DELETE /api/categories/[id] - Delete a category (marketmaster/manager/admin).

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

function parseId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  try {
    return BigInt(raw);
  } catch {
    return null;
  }
}

export async function PATCH(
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
    select: { supermarketId: true },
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

export async function DELETE(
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
      select: { supermarketId: true },
    });
    if (!existingCategory) return notFound("Category not found.");
    if (!canManageCategory(guard.user, existingCategory.supermarketId)) {
      return forbidden("This category belongs to another supermarket.");
    }

    // Detach any products pointing to this category before removing it.
    await prisma.$transaction([
      prisma.product.updateMany({
        where: { categoryId },
        data: { categoryId: null },
      }),
      prisma.category.delete({ where: { id: categoryId } }),
    ]);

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
