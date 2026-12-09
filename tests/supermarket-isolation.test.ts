import { describe, expect, it } from "vitest";
import type { CurrentUser } from "../lib/auth/request";
import {
  canAccessProduct,
  canAccessSale,
  canManageCategory,
  categoryListWhere,
  productScopeWhere,
  resolveStoreScope,
  saleScopeWhere,
  storeAssignmentError,
} from "../lib/supermarket-access";

function user(overrides: Partial<CurrentUser>): CurrentUser {
  return {
    id: 1n,
    username: "user",
    email: "user@example.com",
    fullName: "Test User",
    phone: "",
    address: null,
    role: "manager",
    isActive: true,
    supermarketId: 10n,
    ...overrides,
  };
}

describe("supermarket isolation scope resolution", () => {
  const managerA = user({ role: "manager", supermarketId: 10n });
  const marketmasterB = user({ role: "marketmaster", supermarketId: 20n });
  const unassignedManager = user({ role: "manager", supermarketId: null });
  const admin = user({ role: "admin", supermarketId: null });
  const viewer = user({ role: "viewer", supermarketId: null });

  it("forces store staff to their own supermarket regardless of the request", () => {
    expect(resolveStoreScope(managerA, 20n)).toEqual({
      type: "store",
      supermarketId: 10n,
    });
    expect(resolveStoreScope(managerA)).toEqual({
      type: "store",
      supermarketId: 10n,
    });
    expect(resolveStoreScope(marketmasterB, 10n)).toEqual({
      type: "store",
      supermarketId: 20n,
    });
  });

  it("gives unassigned store staff an empty scope", () => {
    expect(resolveStoreScope(unassignedManager, 10n)).toEqual({
      type: "none",
    });
    const where = productScopeWhere(unassignedManager, 10n);
    expect(where.id).toEqual({ in: [] });
  });

  it("lets platform roles scope explicitly or see all", () => {
    expect(resolveStoreScope(admin, 20n)).toEqual({
      type: "store",
      supermarketId: 20n,
    });
    expect(resolveStoreScope(admin)).toEqual({ type: "all" });
    expect(resolveStoreScope(viewer)).toEqual({ type: "all" });
  });

  it("restricts product queries to the caller's store only (no shared NULL)", () => {
    expect(productScopeWhere(managerA, 20n)).toEqual({
      supermarketId: 10n,
    });
    expect(productScopeWhere(admin)).toEqual({});
    expect(productScopeWhere(admin, 20n)).toEqual({ supermarketId: 20n });
  });

  it("denies store staff access to other stores' and unassigned products", () => {
    expect(canAccessProduct(managerA, 10n)).toBe(true);
    expect(canAccessProduct(managerA, 20n)).toBe(false);
    expect(canAccessProduct(managerA, null)).toBe(false);
    expect(canAccessProduct(unassignedManager, 10n)).toBe(false);
    expect(canAccessProduct(admin, null)).toBe(true);
    expect(canAccessProduct(admin, 20n)).toBe(true);
  });

  it("lets store staff access sales they rung up or containing their products", () => {
    expect(
      canAccessSale(managerA, {
        userSupermarketId: 10n,
        itemSupermarketIds: [10n],
      }),
    ).toBe(true);
    // Sale rung up by someone outside store A but containing store A's product.
    expect(
      canAccessSale(managerA, {
        userSupermarketId: null,
        itemSupermarketIds: [20n, 10n],
      }),
    ).toBe(true);
    expect(
      canAccessSale(managerA, {
        userSupermarketId: 20n,
        itemSupermarketIds: [20n],
      }),
    ).toBe(false);
    expect(
      canAccessSale(admin, { userSupermarketId: 20n, itemSupermarketIds: [] }),
    ).toBe(true);
  });

  it("requires every manager/marketmaster to be assigned to a supermarket", () => {
    expect(storeAssignmentError("manager", 10n)).toBeNull();
    expect(storeAssignmentError("marketmaster", 10n)).toBeNull();
    expect(storeAssignmentError("manager", null)).toMatch(/assigned to a supermarket/);
    expect(storeAssignmentError("marketmaster", undefined)).toMatch(
      /assigned to a supermarket/,
    );
    expect(storeAssignmentError("admin", null)).toBeNull();
    expect(storeAssignmentError("viewer", null)).toBeNull();
    expect(storeAssignmentError("admin", 10n)).toMatch(/Only manager/);
  });

  it("limits category management to the owning supermarket's staff", () => {
    expect(canManageCategory(managerA, 10n)).toBe(true);
    expect(canManageCategory(managerA, 20n)).toBe(false);
    // Platform (unassigned) categories are admin-managed only.
    expect(canManageCategory(managerA, null)).toBe(false);
    expect(canManageCategory(marketmasterB, 20n)).toBe(true);
    expect(canManageCategory(admin, null)).toBe(true);
    expect(canManageCategory(admin, 20n)).toBe(true);
  });

  it("scopes category lists per supermarket while keeping legacy platform categories visible", () => {
    // Store staff: own store's categories plus legacy platform (NULL) ones.
    expect(categoryListWhere(managerA)).toEqual({
      OR: [{ supermarketId: 10n }, { supermarketId: null }],
    });
    // Platform roles with no store filter see every category.
    expect(categoryListWhere(admin)).toEqual({});
    expect(categoryListWhere(admin, 20n)).toEqual({
      OR: [{ supermarketId: 20n }, { supermarketId: null }],
    });
    expect(categoryListWhere(unassignedManager)).toEqual({ id: { in: [] } });
  });

  it("builds a staff sale filter covering own sales and own-product orders", () => {
    const where = saleScopeWhere(managerA, 20n);
    const or = where.OR as Array<Record<string, unknown>>;
    expect(or).toHaveLength(2);
    expect(or[0]).toEqual({ user: { is: { supermarketId: 10n } } });
    expect(or[1]).toEqual({
      items: { some: { product: { supermarketId: 10n } } },
    });
    // Platform scope keeps cashier-store semantics.
    expect(saleScopeWhere(admin, 20n)).toEqual({
      user: { is: { supermarketId: 20n } },
    });
    expect(saleScopeWhere(admin)).toEqual({});
  });
});
