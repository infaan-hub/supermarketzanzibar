// POST /api/categories/seed-routes - Create the 18 standard categories.
//
// Idempotent: only categories whose names are not already present in the
// caller's scope are inserted. Store staff seed under their own
// supermarket; admins seed platform categories unless a supermarket id is
// passed in the body.

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { json, serverError, validationError } from "@/lib/http";
import { requireProductManager } from "@/lib/auth/request";
import {
  isStoreStaffRole,
  ownSupermarketId,
} from "@/lib/supermarket-access";

const STANDARD_CATEGORIES: Array<{ name: string; description: string }> = [
  { name: "Staples & Grains", description: "Rice, flour, pasta and other dry staples." },
  { name: "Oils, Sauces & Spreads", description: "Cooking oils, sauces and spreads." },
  { name: "Cereals, Snacks & Canned", description: "Breakfast cereals, snacks and canned goods." },
  { name: "Soft Drinks & Juices", description: "Sodas, juices and soft drinks." },
  { name: "Water & Multipacks", description: "Bottled water and multipack drinks." },
  { name: "Chilled Beverages", description: "Chilled drinks and bottled beverages." },
  { name: "Fresh Fruits", description: "Fresh fruit and fruit baskets." },
  { name: "Fresh Vegetables", description: "Fresh vegetables and greens." },
  { name: "Milk & Yogurt", description: "Milk, yogurt and cultured dairy." },
  { name: "Butter, Cheese & Eggs", description: "Butter, cheese and eggs." },
  { name: "Frozen Meals & Vegetables", description: "Frozen ready meals and vegetables." },
  { name: "Ice Cream & Poultry", description: "Ice cream and frozen poultry." },
  { name: "Bakery", description: "Bread, pastries and baked goods." },
  { name: "Meat & Seafood", description: "Fresh meat, poultry and seafood." },
  { name: "Soap & Oral Care", description: "Soap, toothpaste and oral care." },
  { name: "Hair, Skin & Fragrance", description: "Hair care, skin care and fragrance." },
  { name: "Household & Cleaning", description: "Cleaning products and household essentials." },
  { name: "Electronics & Accessories", description: "Electronics and accessories." },
];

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
    const existingNames = new Set(
      existing.map((c) => c.name.trim().toLowerCase()),
    );

    const created: string[] = [];
    let alreadyExisted = 0;
    for (const category of STANDARD_CATEGORIES) {
      if (existingNames.has(category.name.trim().toLowerCase())) {
        alreadyExisted += 1;
        continue;
      }
      // Re-check right before inserting so two managers opening the page at
      // the same time cannot create duplicate rows for the same name.
      const duplicate = await prisma.category.findFirst({
        where: {
          name: { equals: category.name, mode: "insensitive" },
          supermarketId: ownerId,
        },
        select: { id: true },
      });
      if (duplicate) {
        alreadyExisted += 1;
        continue;
      }

      await prisma.category.create({
        data: {
          name: category.name,
          description: category.description,
          supermarketId: ownerId,
        },
      });
      created.push(category.name);
    }

    return json({
      total: STANDARD_CATEGORIES.length,
      created,
      createdCount: created.length,
      alreadyExisted,
    });
  } catch (error) {
    console.error("Seed categories failed:", error);
    return serverError("Unable to create standard categories.");
  }
}
