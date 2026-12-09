import { describe, expect, it } from "vitest";
import {
  ALL_ROLES,
  ADMIN_LOGIN_PATH,
  adminCanonicalRedirect,
  canAccessPath,
  canSignInAtAdminLogin,
  canSignInAtStoreLogin,
  defaultHomeForRole,
  isAdminLoginPath,
  isAdminRole,
  isAuthUtilityPath,
  isExplorerRole,
  isInventoryRole,
  isManagerOnlyRole,
  isManagerRole,
  isMarketMasterRole,
  isPosRole,
  isProductRole,
  isPublicPath,
  isStaffRole,
  isStoreLoginPath,
  loginPathForPath,
  loginPathForRole,
  managerCanonicalRedirect,
  marketCanonicalRedirect,
  portalHref,
  roleDescription,
  roleLabel,
  storeLoginSupermarketId,
} from "../lib/auth/roles";
import {
  DEFAULT_STORE_SETTINGS,
  sanitizeStoreSettings,
} from "../lib/store-settings";
import {
  hashPassword,
  isUsablePassword,
  verifyPassword,
} from "../lib/auth/password";
import { generateReceipt } from "../lib/receipt";
import {
  PUSH_PROMPT_COOLDOWN_MS,
  isAndroidDevice,
  isInAppBrowser,
  isIosDevice,
  isPushSupported,
  isStandaloneDisplay,
} from "../lib/push-client";
import { env } from "../lib/env";
import {
  recallLastSupermarketGateway,
  rememberSupermarketGateway,
  supermarketLoginPath,
  supermarketLoginUrl,
  whatsappShareUrl,
} from "../lib/supermarket-links";
import {
  clearFailedLoginAttempts,
  FAILED_LOGIN_WINDOW_MS,
  isLargeDiscount,
  LARGE_DISCOUNT_THRESHOLD_PCT,
  NOTIFICATION_TTL_MS,
  recordFailedLoginAttempt,
  stockCrossing,
} from "../lib/notifications";
import {
  SUPPORT_PHONE_LABEL,
  SUPPORT_PHONE_URL,
  SUPPORT_WHATSAPP_CHAT_URL,
  SUPPORT_WHATSAPP_DIGITS,
} from "../lib/support";

describe("RBAC path and role guards", () => {
  it("registers manager and marketmaster while removing cashier, inventory_staff, and driver", () => {
    expect(ALL_ROLES).toContain("admin");
    expect(ALL_ROLES).toContain("manager");
    expect(ALL_ROLES).toContain("marketmaster");
    expect(ALL_ROLES).not.toContain("cashier");
    expect(ALL_ROLES).not.toContain("inventory_staff");
    expect(ALL_ROLES).not.toContain("driver");
    expect(ALL_ROLES).not.toContain("customer");
    expect(ALL_ROLES).not.toContain("supplier");

    // Removed roles have zero operational access.
    expect(isStaffRole("cashier")).toBe(false);
    expect(isPosRole("cashier")).toBe(false);
    expect(isProductRole("cashier")).toBe(false);
    expect(isInventoryRole("inventory_staff")).toBe(false);
    expect(isStaffRole("inventory_staff")).toBe(false);
    expect(isStaffRole("driver")).toBe(false);
    expect(isStaffRole("supplier")).toBe(false);
    expect(isInventoryRole("supplier")).toBe(false);
    expect(canAccessPath("cashier", "/pos")).toBe(false);
    expect(canAccessPath("cashier", "/dashboard")).toBe(false);
    expect(canAccessPath("inventory_staff", "/shelves")).toBe(false);
    expect(canAccessPath("inventory_staff", "/stock")).toBe(false);
    expect(canAccessPath("driver", "/dashboard")).toBe(false);
    expect(canAccessPath("driver", "/pos")).toBe(false);
  });

  it("allows guest public storefront and scoped auth paths without any role", () => {
    expect(isPublicPath("/")).toBe(true);
    expect(isPublicPath("/3d-store")).toBe(false);
    expect(isPublicPath("/store-3d")).toBe(false);
    // There is no generic /login or /register page anymore: store staff sign
    // in per supermarket, admins at the admin login.
    expect(isPublicPath("/login")).toBe(false);
    expect(isPublicPath("/login/12")).toBe(true);
    expect(isPublicPath("/login/abc")).toBe(false);
    expect(isPublicPath("/admin-admin/login")).toBe(true);
    expect(isPublicPath("/register")).toBe(false);
    expect(isPublicPath("/unauthorized")).toBe(true);
    expect(isPublicPath("/dashboard")).toBe(false);
    expect(isPublicPath("/orders")).toBe(false);
    expect(isPublicPath("/history")).toBe(false);
    expect(isPublicPath("/admin")).toBe(false);
    expect(canAccessPath(null, "/")).toBe(true);
    expect(canAccessPath(null, "/3d-store")).toBe(false);
    expect(canAccessPath(null, "/store-3d")).toBe(false);
    expect(canAccessPath(null, "/login")).toBe(false);
    expect(canAccessPath(null, "/login/12")).toBe(true);
    expect(canAccessPath(null, "/admin-admin/login")).toBe(true);
    expect(canAccessPath(null, "/register")).toBe(false);
    expect(canAccessPath(null, "/dashboard")).toBe(false);
    expect(isStoreLoginPath("/login/12")).toBe(true);
    expect(isStoreLoginPath("/login/12/")).toBe(true);
    expect(isStoreLoginPath("/login")).toBe(false);
    expect(isStoreLoginPath("/login/abc")).toBe(false);
    expect(storeLoginSupermarketId("/login/12")).toBe("12");
    expect(storeLoginSupermarketId("/login/abc")).toBeNull();
    expect(isAdminLoginPath("/admin-admin/login")).toBe(true);
    expect(isAdminLoginPath("/admin/login")).toBe(false);
    expect(isAuthUtilityPath("/login/12")).toBe(true);
    expect(isAuthUtilityPath("/admin-admin/login")).toBe(true);
    expect(isAuthUtilityPath("/register")).toBe(false);
  });

  it("scopes sign-in pages per supermarket and administrator", () => {
    expect(ADMIN_LOGIN_PATH).toBe("/admin-admin/login");

    // Login page targets by account.
    expect(loginPathForRole("admin")).toBe("/admin-admin/login");
    expect(loginPathForRole("admin", "9")).toBe("/admin-admin/login");
    expect(loginPathForRole("manager", "9")).toBe("/login/9");
    expect(loginPathForRole("marketmaster", 9n)).toBe("/login/9");
    expect(loginPathForRole("manager")).toBe("/");
    expect(loginPathForRole("viewer", "9")).toBe("/");

    // Where unauthenticated visitors are sent.
    expect(loginPathForPath("/admin/users")).toBe("/admin-admin/login");
    expect(loginPathForPath("/manager/pos")).toBe("/");
    expect(loginPathForPath("/market/pos")).toBe("/");
    expect(loginPathForPath("/dashboard")).toBe("/");
    expect(loginPathForPath("/")).toBe("/");

    // Administrator login gate: admins only.
    expect(canSignInAtAdminLogin("admin")).toBe(true);
    expect(canSignInAtAdminLogin("manager")).toBe(false);
    expect(canSignInAtAdminLogin("marketmaster")).toBe(false);
    expect(canSignInAtAdminLogin("viewer")).toBe(false);

    // Supermarket login gate: assigned managers/marketmasters of that
    // supermarket only.
    expect(canSignInAtStoreLogin("manager", 9n, "9")).toBe(true);
    expect(canSignInAtStoreLogin("marketmaster", "9", 9n)).toBe(true);
    expect(canSignInAtStoreLogin("manager", 10n, "9")).toBe(false);
    expect(canSignInAtStoreLogin("manager", null, "9")).toBe(false);
    expect(canSignInAtStoreLogin("admin", null, "9")).toBe(false);
    expect(canSignInAtStoreLogin("admin", 9n, "9")).toBe(false);
    expect(canSignInAtStoreLogin("viewer", 9n, "9")).toBe(false);
  });

  it("restricts /admin/*, /users, and /settings strictly to admin", () => {
    expect(canAccessPath("admin", "/admin")).toBe(true);
    expect(canAccessPath("admin", "/admin/users")).toBe(true);
    expect(canAccessPath("admin", "/admin/management")).toBe(true);
    expect(canAccessPath("manager", "/admin/management")).toBe(false);
    expect(canAccessPath("admin", "/users")).toBe(true);
    expect(canAccessPath("admin", "/settings")).toBe(true);
    expect(canAccessPath("admin", "/supermarket")).toBe(true);
    expect(canAccessPath("admin", "/store")).toBe(true);
    expect(canAccessPath("admin", "/admin/supermarket")).toBe(true);
    expect(canAccessPath("admin", "/admin/store")).toBe(true);

    expect(canAccessPath("marketmaster", "/admin")).toBe(false);
    expect(canAccessPath("marketmaster", "/admin/pos")).toBe(false);
    expect(canAccessPath("marketmaster", "/users")).toBe(false);
    expect(canAccessPath("marketmaster", "/settings")).toBe(false);
    expect(canAccessPath("marketmaster", "/supermarket")).toBe(false);
    expect(canAccessPath("marketmaster", "/store")).toBe(false);
    expect(canAccessPath("manager", "/admin/users")).toBe(false);
    expect(canAccessPath("manager", "/users")).toBe(false);
    expect(canAccessPath("manager", "/settings")).toBe(false);
    expect(canAccessPath("manager", "/supermarket")).toBe(false);
    expect(canAccessPath("manager", "/store")).toBe(false);
    expect(canAccessPath("supplier", "/admin")).toBe(false);
  });

  it("allows admin and manager across all store, inventory, stock, and POS activities", () => {
    expect(canAccessPath("admin", "/reports")).toBe(true);
    expect(canAccessPath("manager", "/reports")).toBe(true);
    expect(canAccessPath("manager", "/dashboard")).toBe(true);
    expect(canAccessPath("manager", "/pos")).toBe(true);
    expect(canAccessPath("manager", "/sales")).toBe(true);
    expect(canAccessPath("manager", "/payments")).toBe(true);
    expect(canAccessPath("manager", "/products")).toBe(true);
    expect(canAccessPath("manager", "/products/12")).toBe(true);
    expect(canAccessPath("manager", "/categories")).toBe(true);
    expect(canAccessPath("manager", "/barcodes")).toBe(true);
    expect(canAccessPath("manager", "/stock")).toBe(true);
    expect(canAccessPath("manager", "/stock/movements")).toBe(true);

    expect(canAccessPath("customer", "/reports")).toBe(false);
  });

  it("scopes marketmaster to POS, sales, payments, and all products", () => {
    expect(canAccessPath("marketmaster", "/dashboard")).toBe(true);
    expect(canAccessPath("marketmaster", "/pos")).toBe(true);
    expect(canAccessPath("marketmaster", "/shopping-cart")).toBe(true);
    expect(canAccessPath("marketmaster", "/sales")).toBe(true);
    expect(canAccessPath("marketmaster", "/payments")).toBe(true);
    expect(canAccessPath("marketmaster", "/products")).toBe(true);
    expect(canAccessPath("marketmaster", "/products/12")).toBe(true);
    expect(canAccessPath("marketmaster", "/categories")).toBe(true);
    expect(canAccessPath("marketmaster", "/barcodes")).toBe(true);

    // Stock & reports belong to Manager/Admin.
    expect(canAccessPath("marketmaster", "/reports")).toBe(false);
    expect(canAccessPath("marketmaster", "/stock")).toBe(false);
    expect(canAccessPath("marketmaster", "/stock/movements")).toBe(false);

    // Removed supplier role has no portal or operational access; there is
    // no customer role or portal either.
    expect(canAccessPath("supplier", "/supplier")).toBe(false);
    expect(canAccessPath("supplier", "/supplier/orders")).toBe(false);
    expect(canAccessPath("supplier", "/stock/movements")).toBe(false);
    expect(canAccessPath("customer", "/dashboard")).toBe(false);
    expect(canAccessPath("customer", "/orders")).toBe(false);
    expect(canAccessPath("customer", "/history")).toBe(false);
    expect(canAccessPath("customer", "/3d-store")).toBe(false);
    expect(canAccessPath("customer", "/pos")).toBe(false);
    expect(canAccessPath("customer", "/")).toBe(true);
    expect(canAccessPath("customer", "/store-3d")).toBe(false);
  });

  it("routes each role to its proper portal namespace and default landing page", () => {
    expect(defaultHomeForRole("admin")).toBe("/admin");
    expect(defaultHomeForRole("manager")).toBe("/manager");
    expect(defaultHomeForRole("marketmaster")).toBe("/market");
    expect(defaultHomeForRole("supplier")).toBe("/");
    expect(defaultHomeForRole("customer")).toBe("/");

    expect(portalHref("admin", "/dashboard")).toBe("/admin");
    expect(portalHref("admin", "/products")).toBe("/admin/products");
    expect(portalHref("admin", "/management")).toBe("/admin/management");
    expect(portalHref("admin", "/")).toBe("/");

    expect(portalHref("manager", "/dashboard")).toBe("/manager");
    expect(portalHref("manager", "/stock")).toBe("/manager/stock");
    expect(portalHref("manager", "/products")).toBe("/manager/products");
    expect(portalHref("manager", "/manager/stock")).toBe("/manager/stock");
    expect(portalHref("manager", "/setting")).toBe("/manager/setting");
    expect(portalHref("manager", "/")).toBe("/");

    expect(portalHref("marketmaster", "/dashboard")).toBe("/market");
    expect(portalHref("marketmaster", "/products")).toBe("/market/products");
    expect(portalHref("marketmaster", "/pos")).toBe("/market/pos");
    expect(portalHref("marketmaster", "/market/products")).toBe(
      "/market/products",
    );
    expect(portalHref("manager", "/login/9")).toBe("/login/9");
    expect(portalHref("admin", "/admin-admin/login")).toBe("/admin-admin/login");
    expect(portalHref("marketmaster", "/")).toBe("/");

    expect(adminCanonicalRedirect("/dashboard")).toBe("/admin");
    expect(adminCanonicalRedirect("/users")).toBe("/admin/users");
    expect(adminCanonicalRedirect("/pos")).toBe("/admin/pos");
    expect(adminCanonicalRedirect("/admin/users")).toBe(null);
    expect(adminCanonicalRedirect("/manager/stock")).toBe(null);
    expect(adminCanonicalRedirect("/market/products")).toBe(null);
    expect(adminCanonicalRedirect("/login/9")).toBe(null);
    expect(adminCanonicalRedirect("/admin-admin/login")).toBe(null);
    expect(adminCanonicalRedirect("/")).toBe(null);

    expect(managerCanonicalRedirect("/dashboard")).toBe("/manager");
    expect(managerCanonicalRedirect("/stock")).toBe("/manager/stock");
    expect(managerCanonicalRedirect("/products/42")).toBe("/manager/products/42");
    expect(managerCanonicalRedirect("/manager/stock")).toBe(null);
    expect(managerCanonicalRedirect("/admin/users")).toBe(null);
    expect(managerCanonicalRedirect("/market/products")).toBe(null);
    expect(managerCanonicalRedirect("/users")).toBe(null);
    expect(managerCanonicalRedirect("/settings")).toBe(null);
    expect(managerCanonicalRedirect("/login/9")).toBe(null);
    expect(managerCanonicalRedirect("/")).toBe(null);

    expect(marketCanonicalRedirect("/dashboard")).toBe("/market");
    expect(marketCanonicalRedirect("/products")).toBe("/market/products");
    expect(marketCanonicalRedirect("/products/42")).toBe("/market/products/42");
    expect(marketCanonicalRedirect("/pos")).toBe("/market/pos");
    expect(marketCanonicalRedirect("/market/products")).toBe(null);
    expect(marketCanonicalRedirect("/manager/stock")).toBe(null);
    expect(marketCanonicalRedirect("/admin/users")).toBe(null);
    expect(marketCanonicalRedirect("/users")).toBe(null);
    expect(marketCanonicalRedirect("/")).toBe(null);

    // `/manager` and `/manager/*` are specialized strictly for Manager.
    expect(canAccessPath("manager", "/manager")).toBe(true);
    expect(canAccessPath("manager", "/manager/stock")).toBe(true);
    expect(canAccessPath("manager", "/manager/products")).toBe(true);
    expect(canAccessPath("admin", "/manager")).toBe(false);
    expect(canAccessPath("admin", "/manager/stock")).toBe(false);
    expect(canAccessPath("marketmaster", "/manager")).toBe(false);
    expect(canAccessPath("marketmaster", "/manager/products")).toBe(false);
    expect(canAccessPath("customer", "/manager")).toBe(false);

    // `/market` and `/market/*` are specialized strictly for MarketMaster.
    expect(canAccessPath("marketmaster", "/market")).toBe(true);
    expect(canAccessPath("marketmaster", "/market/products")).toBe(true);
    expect(canAccessPath("marketmaster", "/market/pos")).toBe(true);
    expect(canAccessPath("admin", "/market")).toBe(false);
    expect(canAccessPath("admin", "/market/products")).toBe(false);
    expect(canAccessPath("manager", "/market/products")).toBe(false);
    expect(canAccessPath("customer", "/market")).toBe(false);
  });

  it("allows any authenticated user to access /profile", () => {
    expect(canAccessPath("customer", "/profile")).toBe(true);
    expect(canAccessPath("viewer", "/profile")).toBe(true);
    expect(canAccessPath(null, "/profile")).toBe(false);
  });

  it("normalizes role helpers case-insensitively", () => {
    expect(isAdminRole("ADMIN")).toBe(true);
    expect(isManagerOnlyRole("Manager")).toBe(true);
    expect(isManagerOnlyRole("admin")).toBe(false);
    expect(isManagerOnlyRole("marketmaster")).toBe(false);
    expect(isMarketMasterRole("MarketMaster")).toBe(true);
    expect(roleLabel("marketmaster")).toBe("MarketMaster");
    expect(roleLabel("manager")).toBe("Manager");
    expect(roleDescription("manager")).toContain("inventory");
    expect(roleDescription("marketmaster")).toContain("POS");
    expect(isManagerRole("Manager")).toBe(true);
    expect(isManagerRole("marketmaster")).toBe(false);
    expect(isInventoryRole("manager")).toBe(true);
    expect(isInventoryRole("marketmaster")).toBe(false);
    expect(isProductRole("marketmaster")).toBe(true);
    expect(isProductRole("manager")).toBe(true);
    expect(isPosRole("marketmaster")).toBe(true);
    expect(isPosRole("manager")).toBe(true);
    expect(isPosRole("viewer")).toBe(false);
    expect(isExplorerRole("viewer")).toBe(true);
    expect(isStaffRole("customer")).toBe(false);
  });

  it("enforces viewer read-only RBAC (products yes; POS, stock, users no)", () => {
    expect(canAccessPath("viewer", "/products")).toBe(true);
    expect(canAccessPath("viewer", "/categories")).toBe(true);
    expect(canAccessPath("viewer", "/pos")).toBe(false);
    expect(canAccessPath("viewer", "/stock/movements")).toBe(false);
    expect(canAccessPath("viewer", "/users")).toBe(false);
  });
});

describe("store settings sanitization", () => {
  it("falls back to defaults on invalid or out-of-range values", () => {
    const clean = sanitizeStoreSettings({
      storeName: "   ",
      lowStockThreshold: -5,
      receiptWidth: "invalid" as never,
    });
    expect(clean.storeName).toBe(DEFAULT_STORE_SETTINGS.storeName);
    expect(clean.lowStockThreshold).toBe(
      DEFAULT_STORE_SETTINGS.lowStockThreshold,
    );
    expect(clean.receiptWidth).toBe("80mm");
  });

  it("preserves valid custom store settings", () => {
    const clean = sanitizeStoreSettings({
      storeName: "Zanzibar Fresh Mart",
      lowStockThreshold: 12,
      receiptWidth: "58mm",
    });
    expect(clean.storeName).toBe("Zanzibar Fresh Mart");
    expect(clean.lowStockThreshold).toBe(12);
    expect(clean.receiptWidth).toBe("58mm");
  });
});

describe("text receipt formatting", () => {
  it("formats currency in Tanzanian Shillings without dollar signs", () => {
    const output = generateReceipt({
      saleId: "42",
      controlNumber: "ZN26112200000042",
      customerFullName: "Amina",
      customerEmail: "amina@example.com",
      items: [
        {
          productId: "1",
          productName: "Zanzibar Rice 5kg",
          price: 15000,
          quantity: 2,
          lineTotal: 30000,
        },
      ],
      subtotal: 30000,
      discount: 2000,
      grandTotal: 28000,
      paymentMethod: "mobile_money",
      paymentStatus: "confirmed",
      createdAt: new Date("2026-11-22T09:00:00Z"),
    });

    expect(output).toContain("MARKETPLACE ZANZIBAR RECEIPT");
    expect(output).toContain("Control #: ZN26112200000042");
    expect(output).toContain("Discount");
    expect(output).not.toContain("Tax");
    expect(output).not.toContain("$");
  });
});

describe("public URL configuration", () => {
  it("ignores pasted URL lists so Open Graph images stay absolute", () => {
    const previous = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL =
      "https://infaanmarketplace.vercel.app/, http://localhost:3000";
    try {
      expect(env.appUrl).toBe("https://infaanmarketplace.vercel.app");
      expect(env.publicUrl).toBe("https://infaanmarketplace.vercel.app");
      expect(`${env.publicUrl}/icon-512.png`).toBe(
        "https://infaanmarketplace.vercel.app/icon-512.png",
      );
    } finally {
      if (previous === undefined) {
        delete process.env.NEXT_PUBLIC_APP_URL;
      } else {
        process.env.NEXT_PUBLIC_APP_URL = previous;
      }
    }
  });
});

describe("support contact links", () => {
  it("points WhatsApp chat and call at the 24/7 support number", () => {
    expect(SUPPORT_WHATSAPP_DIGITS).toBe("255711252758");
    expect(SUPPORT_PHONE_LABEL).toBe("+255 711 252 758");
    expect(SUPPORT_PHONE_URL).toBe("tel:+255711252758");
    expect(SUPPORT_WHATSAPP_CHAT_URL).toContain(
      "https://wa.me/255711252758?text=",
    );
    expect(decodeURIComponent(SUPPORT_WHATSAPP_CHAT_URL)).toContain(
      "Marketplace Support",
    );
  });
});

describe("notification trigger helpers", () => {
  it("fires stock alerts only on crossing into low or out of stock", () => {
    expect(stockCrossing(15, 10)?.type).toBe("LOW_STOCK");
    expect(stockCrossing(15, 11)).toBeNull();
    expect(stockCrossing(10, 5)).toBeNull();
    expect(stockCrossing(15, 0)?.type).toBe("OUT_OF_STOCK");
    expect(stockCrossing(5, 0)?.type).toBe("OUT_OF_STOCK");
    expect(stockCrossing(0, 0)).toBeNull();
    expect(stockCrossing(20, 15)).toBeNull();
    expect(stockCrossing(15, 0)?.severity).toBe("critical");
    expect(stockCrossing(15, 10)?.severity).toBe("warning");
  });

  it("flags discounts at or above the large-discount threshold", () => {
    expect(LARGE_DISCOUNT_THRESHOLD_PCT).toBe(20);
    expect(isLargeDiscount(100_000, 20_000)).toBe(true);
    expect(isLargeDiscount(100_000, 25_000)).toBe(true);
    expect(isLargeDiscount(100_000, 19_999)).toBe(false);
    expect(isLargeDiscount(100_000, 0)).toBe(false);
    expect(isLargeDiscount(0, 100)).toBe(false);
    expect(isLargeDiscount(50_000, 10_000)).toBe(true);
    expect(isLargeDiscount(Number.NaN, 100)).toBe(false);
  });

  it("alerts admins at the fifth failed login within the window, then resets", () => {
    const id = "burst-alerts@test.local";
    const t0 = 1_700_000_000_000;
    clearFailedLoginAttempts(id);
    expect(recordFailedLoginAttempt(id, t0)).toBe(false);
    expect(recordFailedLoginAttempt(id, t0 + 1_000)).toBe(false);
    expect(recordFailedLoginAttempt(id, t0 + 2_000)).toBe(false);
    expect(recordFailedLoginAttempt(id, t0 + 3_000)).toBe(false);
    expect(recordFailedLoginAttempt(id, t0 + 4_000)).toBe(true);
    // Counter reset after alerting.
    expect(recordFailedLoginAttempt(id, t0 + 5_000)).toBe(false);
    clearFailedLoginAttempts(id);

    // Attempts older than the window no longer count.
    const id2 = "burst-window@test.local";
    clearFailedLoginAttempts(id2);
    expect(recordFailedLoginAttempt(id2, t0)).toBe(false);
    const later = t0 + FAILED_LOGIN_WINDOW_MS + 1;
    expect(recordFailedLoginAttempt(id2, later)).toBe(false);
    expect(recordFailedLoginAttempt(id2, later + 1)).toBe(false);
    expect(recordFailedLoginAttempt(id2, later + 2)).toBe(false);
    expect(recordFailedLoginAttempt(id2, later + 3)).toBe(false);
    expect(recordFailedLoginAttempt(id2, later + 4)).toBe(true);
    clearFailedLoginAttempts(id2);
  });
});

describe("notification test env switch", () => {
  it("stays disabled unless NOTIFICATION_TEST_ENABLED is true/1", () => {
    const original = process.env.NOTIFICATION_TEST_ENABLED;
    const originalPublic = process.env.VAPID_PUBLIC_KEY;
    const originalPrivate = process.env.VAPID_PRIVATE_KEY;
    try {
      delete process.env.NOTIFICATION_TEST_ENABLED;
      expect(env.notificationTestEnabled).toBe(false);
      process.env.NOTIFICATION_TEST_ENABLED = "false";
      expect(env.notificationTestEnabled).toBe(false);
      process.env.NOTIFICATION_TEST_ENABLED = "yes";
      expect(env.notificationTestEnabled).toBe(false);
      process.env.NOTIFICATION_TEST_ENABLED = "true";
      expect(env.notificationTestEnabled).toBe(true);
      process.env.NOTIFICATION_TEST_ENABLED = "1";
      expect(env.notificationTestEnabled).toBe(true);

      // Web Push needs both VAPID keys.
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
      expect(env.webPushEnabled).toBe(false);
      process.env.VAPID_PUBLIC_KEY = "BTestPublicKey";
      expect(env.webPushEnabled).toBe(false);
      process.env.VAPID_PRIVATE_KEY = "TestPrivateKey";
      expect(env.webPushEnabled).toBe(true);
    } finally {
      if (original === undefined) delete process.env.NOTIFICATION_TEST_ENABLED;
      else process.env.NOTIFICATION_TEST_ENABLED = original;
      if (originalPublic === undefined) delete process.env.VAPID_PUBLIC_KEY;
      else process.env.VAPID_PUBLIC_KEY = originalPublic;
      if (originalPrivate === undefined) delete process.env.VAPID_PRIVATE_KEY;
      else process.env.VAPID_PRIVATE_KEY = originalPrivate;
    }
  });

  it("re-asks for device permission after 12 hours when dismissed", () => {
    expect(PUSH_PROMPT_COOLDOWN_MS).toBe(12 * 60 * 60 * 1000);
  });

  it("expires inbox notifications after 72 hours", () => {
    expect(NOTIFICATION_TTL_MS).toBe(72 * 60 * 60 * 1000);
  });

  it("reports no browser push support outside a browser (SSR safe)", () => {
    expect(isIosDevice()).toBe(false);
    expect(isAndroidDevice()).toBe(false);
    expect(isInAppBrowser()).toBe(false);
    expect(isStandaloneDisplay()).toBe(false);
    expect(isPushSupported()).toBe(false);
  });

  it("restricts /notification (admin test page) to administrators", () => {
    expect(canAccessPath("admin", "/notification")).toBe(true);
    expect(canAccessPath("admin", "/admin/notification")).toBe(true);
    expect(canAccessPath("manager", "/notification")).toBe(false);
    expect(canAccessPath("marketmaster", "/admin/notification")).toBe(false);
    expect(portalHref("admin", "/notification")).toBe("/admin/notification");
  });
});

describe("admin-set user login passwords", () => {
  it("hashes and verifies PBKDF2-SHA256 login passwords within the 128-char DB limit", () => {
    const raw = "Zanzibar#2026!";
    const hashed = hashPassword(raw);
    expect(hashed.length).toBeLessThanOrEqual(128);
    expect(isUsablePassword(hashed)).toBe(true);
    expect(verifyPassword(raw, hashed)).toBe(true);
    expect(verifyPassword("WrongPassword1!", hashed)).toBe(false);
  });
});

describe("supermarket login links", () => {
  it("builds the per-supermarket login path and absolute URL", () => {
    expect(supermarketLoginPath("1")).toBe("/login/1");
    expect(
      supermarketLoginUrl("https://infaanmarketplace.vercel.app", "1"),
    ).toBe("https://infaanmarketplace.vercel.app/login/1");
    expect(
      supermarketLoginUrl("https://infaanmarketplace.vercel.app/", "12"),
    ).toBe("https://infaanmarketplace.vercel.app/login/12");
  });

  it("builds a WhatsApp share link with the login URL ready to send", () => {
    const url = whatsappShareUrl(
      "https://infaanmarketplace.vercel.app/login/1",
      "Infaan Supermarket",
    );
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    const text = decodeURIComponent(url.slice("https://wa.me/?text=".length));
    expect(text).toBe(
      "Sign in to Infaan Supermarket here: https://infaanmarketplace.vercel.app/login/1",
    );
  });

  it("recalls no gateway outside a browser (SSR safe)", () => {
    expect(recallLastSupermarketGateway()).toBeNull();
    expect(() => rememberSupermarketGateway("1")).not.toThrow();
    expect(() => rememberSupermarketGateway("not-a-number")).not.toThrow();
    expect(recallLastSupermarketGateway()).toBeNull();
  });
});

