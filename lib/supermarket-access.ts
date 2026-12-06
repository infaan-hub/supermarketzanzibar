// Supermarket data isolation.
//
// Every product belongs to exactly one supermarket (`Product.supermarketId`).
// Managers and marketmasters are store staff: server-side they are locked to
// their own supermarket's products, stock, movements, and sales no matter
// what a client sends. Admins (and the read-only viewer) are platform-wide
// and may use the optional scope parameter. Legacy products with a NULL
// supermarketId belong to no store: store staff cannot see or use them, and
// new products must always be assigned to a supermarket (enforced in the
// product create route).

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/request";
import { isAdminRole, normalizeRole } from "@/lib/auth/roles";

export type StoreScope =
  | { type: "all" }
  | { type: "store"; supermarketId: bigint }
  | { type: "none" };

/** Roles tied to a single supermarket (the store's own staff). */
export function isStoreStaffRole(role: string | null | undefined): boolean {
  const normalized = normalizeRole(role);
  return normalized === "manager" || normalized === "marketmaster";
}

/** Platform-wide roles that may view every supermarket (or all of them). */
export function isPlatformRole(role: string | null | undefined): boolean {
  return isAdminRole(role) || normalizeRole(role) === "viewer";
}

export function ownSupermarketId(user: CurrentUser): bigint | null {
  return user.supermarketId ?? null;
}

/**
 * Assignment invariant for accounts: every manager/marketmaster must be
 * assigned to exactly one supermarket, and no other role may carry a
 * supermarket assignment. Returns an error message when violated.
 */
export function storeAssignmentError(
  role: string | null | undefined,
  supermarketId: bigint | null | undefined,
): string | null {
  if (isStoreStaffRole(role)) {
    if (!supermarketId) {
      return "Manager and marketmaster accounts must be assigned to a supermarket.";
    }
    return null;
  }
  if (supermarketId) {
    return "Only manager and marketmaster accounts can be assigned to a supermarket.";
  }
  return null;
}

/**
 * Resolves the effective supermarket scope for a caller.
 * - Store staff: always their own store (`none` when unassigned); any
 *   requested scope is ignored.
 * - Platform roles: the requested store when given, otherwise `all`.
 * - Other roles (supplier/customer): treated as platform for scoping;
 *   finer ownership checks happen at the point of use.
 */
export function resolveStoreScope(
  user: CurrentUser,
  requestedSupermarketId?: bigint | null,
): StoreScope {
  if (isStoreStaffRole(user.role)) {
    const own = ownSupermarketId(user);
    return own ? { type: "store", supermarketId: own } : { type: "none" };
  }
  return requestedSupermarketId
    ? { type: "store", supermarketId: requestedSupermarketId }
    : { type: "all" };
}

/** True when the caller may access a product owned by `productSupermarketId`. */
export function canAccessProduct(
  user: CurrentUser,
  productSupermarketId: bigint | null,
): boolean {
  if (isPlatformRole(user.role)) return true;
  if (isStoreStaffRole(user.role)) {
    const own = ownSupermarketId(user);
    return own !== null && productSupermarketId === own;
  }
  return false;
}

/**
 * Prisma fragment restricting a product query to the caller's scope:
 * `{}` (all), `{ supermarketId }` (one store), or an impossible match for
 * store staff with no supermarket assigned.
 */
export function productScopeWhere(
  user: CurrentUser,
  requestedSupermarketId?: bigint | null,
): Prisma.ProductWhereInput {
  const scope = resolveStoreScope(user, requestedSupermarketId);
  if (scope.type === "all") return {};
  if (scope.type === "none") return { id: { in: [] } };
  return { supermarketId: scope.supermarketId };
}

/** Product filter for global-showcase payloads (3D twin, realtime events). */
export interface StoreDataScope {
  supermarketId?: bigint;
  supplierId?: bigint;
}

/**
 * Resolves the product-data scope for showcase payloads: platform roles are
 * unrestricted; store staff are locked to their supermarket (impossible id
 * -1 when unassigned); suppliers to products they supply.
 */
export async function resolveStoreDataScope(
  user: CurrentUser,
): Promise<StoreDataScope | undefined> {
  if (isPlatformRole(user.role)) return undefined;
  if (normalizeRole(user.role) === "supplier") {
    const supplier = await prisma.supplier.findFirst({
      where: { userId: user.id },
      select: { id: true },
    });
    return { supplierId: supplier?.id ?? -1n };
  }
  if (isStoreStaffRole(user.role)) {
    return { supermarketId: ownSupermarketId(user) ?? -1n };
  }
  return undefined;
}

/**
 * True when the caller may manage (rename/delete) a category: platform
 * roles manage any; store staff only their own supermarket's categories
 * (platform categories with NULL supermarket are admin-managed).
 */
export function canManageCategory(
  user: CurrentUser,
  categorySupermarketId: bigint | null,
): boolean {
  if (isPlatformRole(user.role)) return true;
  if (!isStoreStaffRole(user.role)) return false;
  const own = ownSupermarketId(user);
  return own !== null && categorySupermarketId === own;
}

/**
 * Category list visibility for picker-style lists: store staff see their
 * own supermarket's categories plus platform (NULL) ones; platform roles
 * see everything. When `exactSupermarketId` is given (management views),
 * only that supermarket's own categories are visible.
 */
export function categoryListWhere(
  user: CurrentUser,
  exactSupermarketId?: bigint | null,
): Prisma.CategoryWhereInput {
  const scope = resolveStoreScope(user, exactSupermarketId);
  if (scope.type === "all") return {};
  if (scope.type === "none") return { id: { in: [] } };
  if (exactSupermarketId && !isStoreStaffRole(user.role)) {
    return { supermarketId: scope.supermarketId };
  }
  return {
    OR: [{ supermarketId: scope.supermarketId }, { supermarketId: null }],
  };
}

/** Minimal sale shape needed for access decisions. */
export interface SaleAccessShape {
  userSupermarketId: bigint | null;
  itemSupermarketIds: Array<bigint | null>;
}

/**
 * True when the caller may access a sale: platform roles always; store staff
 * when they rung up the sale or the sale contains one of their store's
 * products (customer orders fulfilled by the store).
 */
export function canAccessSale(user: CurrentUser, sale: SaleAccessShape): boolean {
  if (isPlatformRole(user.role)) return true;
  if (!isStoreStaffRole(user.role)) return false;
  const own = ownSupermarketId(user);
  if (!own) return false;
  return (
    sale.userSupermarketId === own || sale.itemSupermarketIds.includes(own)
  );
}

/** Loads the access-relevant supermarket ids for a sale, or null if absent. */
export async function getSaleAccessShape(
  saleId: bigint,
): Promise<SaleAccessShape | null> {
  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    select: {
      user: { select: { supermarketId: true } },
      items: {
        select: { product: { select: { supermarketId: true } } },
      },
    },
  });
  if (!sale) return null;
  return {
    userSupermarketId: sale.user?.supermarketId ?? null,
    itemSupermarketIds: sale.items.map((item) => item.product.supermarketId),
  };
}

/**
 * Prisma fragment restricting a sale query to the caller's scope. Platform
 * roles keep the legacy "cashier's supermarket" meaning when scoped; store
 * staff additionally see customer orders containing their products.
 */
export function saleScopeWhere(
  user: CurrentUser,
  requestedSupermarketId?: bigint | null,
): Prisma.SaleWhereInput {
  const scope = resolveStoreScope(user, requestedSupermarketId);
  if (scope.type === "all") return {};
  if (scope.type === "none") return { id: { in: [] } };
  if (isStoreStaffRole(user.role)) {
    return {
      OR: [
        { user: { is: { supermarketId: scope.supermarketId } } },
        {
          items: {
            some: { product: { supermarketId: scope.supermarketId } },
          },
        },
      ],
    };
  }
  return { user: { is: { supermarketId: scope.supermarketId } } };
}
