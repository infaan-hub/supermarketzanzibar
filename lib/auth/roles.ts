// Role-Based Access Control (RBAC) & multi-portal routing policy shared by
// API routes, AuthProvider, Sidebar, Header, and pages.
//
// Portal layout:
// - Guest (no login): `/` (supermarket picker linking to each store's own
//   login page), `/login/<supermarketId>`, `/admin-admin/login`,
//   `/unauthorized`.
// - Admin (`admin`): ALL management pages live under `/admin/*`, including user
//   registration for `manager`, `marketmaster`, and other roles. Admins sign
//   in only at `/admin-admin/login`.
// - Manager (`manager`): ALL manager pages live under `/manager/*` — inventory,
//   stock, products, POS, reports. Managers sign in only at their own
//   supermarket's `/login/<supermarketId>` page.
// - MarketMaster (`marketmaster`): ALL MarketMaster pages live under `/market/*` —
//   POS (checkout, sales, payments) and all products (catalogue, categories, barcodes).
//   MarketMasters sign in only at their own supermarket's `/login/<id>` page.
// - Viewer (`viewer`): read-only exploration of overview and products. Viewer
//   accounts cannot sign in.

export const ALL_ROLES = [
  "admin",
  "manager",
  "marketmaster",
  "viewer",
] as const;

export const ADMIN_ROLES: readonly string[] = ["admin"];
export const MANAGER_PORTAL_ROLES: readonly string[] = ["manager"];
export const MARKET_ROLES: readonly string[] = ["marketmaster"];
export const MANAGER_ROLES: readonly string[] = ["admin", "manager"];
export const INVENTORY_ROLES: readonly string[] = [
  "admin",
  "manager",
];
export const PRODUCT_ROLES: readonly string[] = [
  "admin",
  "manager",
  "marketmaster",
];
export const POS_ROLES: readonly string[] = [
  "admin",
  "manager",
  "marketmaster",
];
export const STAFF_ROLES: readonly string[] = [
  "admin",
  "manager",
  "marketmaster",
];
export const EXPLORE_ROLES: readonly string[] = [
  "admin",
  "manager",
  "marketmaster",
  "viewer",
];
export const DASHBOARD_ROLES: readonly string[] = [
  "admin",
  "manager",
  "marketmaster",
  "viewer",
];

/** Paths accessible without signing in. Login pages are matched by helpers below. */
export const PUBLIC_PATHS = ["/", "/stores", "/unauthorized"] as const;

/** Administrator sign-in page (admins only). */
export const ADMIN_LOGIN_PATH = "/admin-admin/login";

/** Supermarket id segment of a store login path (`/login/<id>`), or null. */
export function storeLoginSupermarketId(pathname: string): string | null {
  const match = pathname.match(/^\/login\/(\d+)\/?$/);
  return match ? match[1] : null;
}

export function isStoreLoginPath(pathname: string): boolean {
  return storeLoginSupermarketId(pathname) !== null;
}

export function isAdminLoginPath(pathname: string): boolean {
  return pathname === ADMIN_LOGIN_PATH || pathname.startsWith(`${ADMIN_LOGIN_PATH}/`);
}

/**
 * Sign-in page for an account: admins use the admin login; managers and
 * marketmasters use their own supermarket's login page. Viewer accounts (and
 * store staff with no supermarket assigned) have no sign-in page and land on
 * the supermarket picker at `/`.
 */
export function loginPathForRole(
  role: string | null | undefined,
  supermarketId?: string | bigint | null,
): string {
  const normalized = normalizeRole(role);
  if (normalized === "admin") return ADMIN_LOGIN_PATH;
  if (
    (normalized === "manager" || normalized === "marketmaster") &&
    supermarketId !== null &&
    supermarketId !== undefined &&
    supermarketId !== ""
  ) {
    return `/login/${supermarketId.toString()}`;
  }
  return "/";
}

/**
 * Where an unauthenticated visitor heading to `pathname` is sent to sign in:
 * admin pages go to the admin login; everything else goes to the supermarket
 * picker at `/` (staff then pick their own supermarket's login page).
 */
export function loginPathForPath(pathname: string): string {
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return ADMIN_LOGIN_PATH;
  }
  return "/";
}

/** True when `role` may sign in through the administrator login page. */
export function canSignInAtAdminLogin(role: string | null | undefined): boolean {
  return normalizeRole(role) === "admin";
}

/**
 * True when an account may sign in through a specific supermarket's login
 * page: managers and marketmasters assigned to that supermarket only.
 */
export function canSignInAtStoreLogin(
  role: string | null | undefined,
  userSupermarketId: bigint | string | null | undefined,
  supermarketId: bigint | string,
): boolean {
  const normalized = normalizeRole(role);
  if (normalized !== "manager" && normalized !== "marketmaster") return false;
  if (userSupermarketId === null || userSupermarketId === undefined || userSupermarketId === "") {
    return false;
  }
  return userSupermarketId.toString() === supermarketId.toString();
}

export function normalizeRole(role: string | null | undefined): string {
  return (role ?? "").trim().toLowerCase();
}

export function isAdminRole(role: string | null | undefined): boolean {
  return ADMIN_ROLES.includes(normalizeRole(role));
}

export function isMarketMasterRole(role: string | null | undefined): boolean {
  return normalizeRole(role) === "marketmaster";
}

export function isManagerOnlyRole(role: string | null | undefined): boolean {
  return normalizeRole(role) === "manager";
}

export function isManagerRole(role: string | null | undefined): boolean {
  return MANAGER_ROLES.includes(normalizeRole(role));
}

export function isInventoryRole(role: string | null | undefined): boolean {
  return INVENTORY_ROLES.includes(normalizeRole(role));
}

export function isProductRole(role: string | null | undefined): boolean {
  return PRODUCT_ROLES.includes(normalizeRole(role));
}

export function isPosRole(role: string | null | undefined): boolean {
  return POS_ROLES.includes(normalizeRole(role));
}

export function isStaffRole(role: string | null | undefined): boolean {
  return STAFF_ROLES.includes(normalizeRole(role));
}

export function isExplorerRole(role: string | null | undefined): boolean {
  return EXPLORE_ROLES.includes(normalizeRole(role));
}

export function isPublicPath(pathname: string): boolean {
  if (pathname === "/") return true;
  if (isAdminLoginPath(pathname) || isStoreLoginPath(pathname)) return true;
  return PUBLIC_PATHS.some(
    (publicPath) =>
      publicPath !== "/" &&
      (pathname === publicPath || pathname.startsWith(`${publicPath}/`)),
  );
}

/** True for auth/status utility pages that render without app shell chrome. */
export function isAuthUtilityPath(pathname: string): boolean {
  return (
    isAdminLoginPath(pathname) ||
    isStoreLoginPath(pathname) ||
    pathname === "/unauthorized" ||
    pathname.startsWith("/unauthorized/")
  );
}

/** Default landing route after sign-in for each role. */
export function defaultHomeForRole(role: string | null | undefined): string {
  const normalized = normalizeRole(role);
  if (normalized === "admin") return "/admin";
  if (normalized === "manager") return "/manager";
  if (normalized === "marketmaster") return "/market";
  if (EXPLORE_ROLES.includes(normalized)) return "/dashboard";
  return "/";
}

/**
 * Rewrite an operational route path into the active role's portal namespace.
 * - `admin`: `/dashboard` -> `/admin`, `/pos` -> `/admin/pos`, `/users` -> `/admin/users`
 * - `manager`: `/dashboard` -> `/manager`, `/stock` -> `/manager/stock`, `/products` -> `/manager/products`
 * - `marketmaster`: `/dashboard` -> `/market`, `/products` -> `/market/products`, `/pos` -> `/market/pos`
 * - other roles: keep root operational routes as-is (e.g. `/dashboard`, `/pos`)
 */
export function portalHref(
  role: string | null | undefined,
  path: string,
): string {
  if (!path.startsWith("/")) return path;
  if (
    path === "/" ||
    isAdminLoginPath(path) ||
    isStoreLoginPath(path) ||
    path.startsWith("/unauthorized") ||
    path === "/admin" ||
    path.startsWith("/admin/") ||
    path === "/manager" ||
    path.startsWith("/manager/") ||
    path === "/market" ||
    path.startsWith("/market/")
  ) {
    return path;
  }

  if (isAdminRole(role)) {
    if (path === "/dashboard") return "/admin";
    if (path.startsWith("/dashboard?")) {
      return `/admin${path.slice("/dashboard".length)}`;
    }
    if (path === "/stock") return "/admin/stock/movements";
    return `/admin${path}`;
  }

  if (isManagerOnlyRole(role)) {
    if (path === "/dashboard") return "/manager";
    if (path.startsWith("/dashboard?")) {
      return `/manager${path.slice("/dashboard".length)}`;
    }
    return `/manager${path}`;
  }

  if (isMarketMasterRole(role)) {
    if (path === "/dashboard") return "/market";
    if (path.startsWith("/dashboard?")) {
      return `/market${path.slice("/dashboard".length)}`;
    }
    return `/market${path}`;
  }

  return path;
}

/**
 * If an administrator visits a legacy non-`/admin/*` management route (like
 * `/dashboard`, `/pos`, `/users`, `/settings`), return its
 * canonical `/admin/...` path so all Admin pages consistently start with `/admin/`.
 * Already-portal paths (`/admin*`, `/manager*`, `/market*`) and auth utility
 * pages are left untouched.
 */
export function adminCanonicalRedirect(pathname: string): string | null {
  if (
    pathname === "/" ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/manager" ||
    pathname.startsWith("/manager/") ||
    pathname === "/market" ||
    pathname.startsWith("/market/") ||
    isAuthUtilityPath(pathname)
  ) {
    return null;
  }
  if (pathname === "/dashboard" || pathname === "/dashboard/") {
    return "/admin";
  }
  if (pathname === "/stock" || pathname === "/stock/") {
    return "/admin/stock/movements";
  }
  return `/admin${pathname}`;
}

/**
 * If a Manager visits an allowed non-`/manager/*` operational route (like
 * `/dashboard`, `/products`, `/stock`, `/pos`, `/reports`, `/profile`),
 * return its canonical `/manager/...` path so all Manager pages consistently
 * live under `/manager/*`. Returns `null` when already under `/manager`, on
 * public routes, or on paths Manager cannot access.
 */
export function managerCanonicalRedirect(pathname: string): string | null {
  if (
    pathname === "/" ||
    pathname === "/manager" ||
    pathname.startsWith("/manager/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/market" ||
    pathname.startsWith("/market/") ||
    isAuthUtilityPath(pathname)
  ) {
    return null;
  }
  if (!canAccessPath("manager", pathname)) {
    return null;
  }
  if (pathname === "/dashboard" || pathname === "/dashboard/") {
    return "/manager";
  }
  return `/manager${pathname}`;
}

/**
 * If a MarketMaster visits an allowed non-`/market/*` operational route (like
 * `/dashboard`, `/products`, `/pos`, `/sales`, `/profile`),
 * return its canonical `/market/...` path so all MarketMaster pages consistently
 * live under `/market/*`. Returns `null` when already under `/market`, on public
 * public routes, or on paths MarketMaster is not authorized to access.
 */
export function marketCanonicalRedirect(pathname: string): string | null {
  if (
    pathname === "/" ||
    pathname === "/market" ||
    pathname.startsWith("/market/") ||
    pathname === "/manager" ||
    pathname.startsWith("/manager/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    isAuthUtilityPath(pathname)
  ) {
    return null;
  }
  if (!canAccessPath("marketmaster", pathname)) {
    return null;
  }
  if (pathname === "/dashboard" || pathname === "/dashboard/") {
    return "/market";
  }
  return `/market${pathname}`;
}

/** Allowed roles for an application pathname. Returns null for any signed-in user (or public). */
export function requiredRolesForPath(
  pathname: string,
): readonly string[] | null {
  if (isPublicPath(pathname)) return null;

  // All `/admin` & `/admin/*` pages belong exclusively to administrators.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    return ADMIN_ROLES;
  }

  // All `/manager` & `/manager/*` pages belong exclusively to Manager.
  if (pathname === "/manager" || pathname.startsWith("/manager/")) {
    return MANAGER_PORTAL_ROLES;
  }

  // All `/market` & `/market/*` pages belong exclusively to MarketMaster.
  if (pathname === "/market" || pathname.startsWith("/market/")) {
    return MARKET_ROLES;
  }

  if (pathname === "/profile" || pathname.startsWith("/profile/")) {
    return null;
  }

  if (
    pathname === "/users" ||
    pathname.startsWith("/users/") ||
    pathname === "/settings" ||
    pathname.startsWith("/settings/") ||
    pathname === "/notification" ||
    pathname.startsWith("/notification/") ||
    pathname === "/supermarket" ||
    pathname.startsWith("/supermarket/") ||
    pathname === "/store" ||
    pathname.startsWith("/store/") ||
    pathname === "/management" ||
    pathname.startsWith("/management/")
  ) {
    return ADMIN_ROLES;
  }

  if (
    pathname === "/reports" ||
    pathname.startsWith("/reports/")
  ) {
    return MANAGER_ROLES;
  }

  if (pathname === "/stock" || pathname.startsWith("/stock/")) {
    return INVENTORY_ROLES;
  }

  if (
    pathname === "/pos" ||
    pathname.startsWith("/pos/") ||
    pathname === "/shopping-cart" ||
    pathname.startsWith("/shopping-cart/") ||
    pathname === "/sales" ||
    pathname.startsWith("/sales/") ||
    pathname === "/payments" ||
    pathname.startsWith("/payments/") ||
    pathname === "/receipt" ||
    pathname.startsWith("/receipt/")
  ) {
    return POS_ROLES;
  }

  if (pathname === "/barcodes" || pathname.startsWith("/barcodes/")) {
    return PRODUCT_ROLES;
  }

  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    return DASHBOARD_ROLES;
  }

  if (
    pathname === "/products" ||
    pathname.startsWith("/products/") ||
    pathname === "/categories" ||
    pathname.startsWith("/categories/")
  ) {
    return EXPLORE_ROLES;
  }

  return STAFF_ROLES;
}

export function canAccessPath(
  role: string | null | undefined,
  pathname: string,
): boolean {
  if (isPublicPath(pathname)) return true;
  const normalized = normalizeRole(role);
  if (!normalized) return false;
  const allowed = requiredRolesForPath(pathname);
  if (allowed === null) return true;
  return allowed.includes(normalized);
}

export function roleLabel(role: string | null | undefined): string {
  const normalized = normalizeRole(role);
  switch (normalized) {
    case "admin":
      return "Admin";
    case "marketmaster":
      return "MarketMaster";
    case "manager":
      return "Manager";
    case "viewer":
      return "Viewer";
    default:
      return normalized
        ? normalized.charAt(0).toUpperCase() + normalized.slice(1)
        : "User";
  }
}

export function roleDescription(role: string | null | undefined): string {
  const normalized = normalizeRole(role);
  switch (normalized) {
    case "admin":
      return "Full system administration, view-all supervision, role reports, user registration, and store settings.";
    case "manager":
      return "Manages all store and MarketMaster operational processes including inventory, viewing products, stock levels, POS, and reports.";
    case "marketmaster":
      return "Manages Point of Sale (POS), sales, payments, and all products, categories, and barcodes.";
    case "viewer":
      return "Read-only access to overview and products. Viewer accounts cannot sign in.";
    default:
      return "Store user account.";
  }
}
