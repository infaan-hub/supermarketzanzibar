// Typed API client with JWT Bearer injection & single-flight auto-refresh.

import {
  clearAccessToken,
  detectSessionClientKind,
  getAccessToken,
  setAccessToken,
} from "@/lib/auth/client";
import type {
  AllBarcodesResponse,
  AuthUser,
  BarcodeLookupResponse,
  CategoriesResponse,
  Category,
  CreateProductRequest,
  DashboardOverview,
  DashboardRange,
  ListOptions,
  LoginResponse,
  NotificationsResponse,
  Payment,
  PaymentsResponse,
  Product,
  ProductDetail,
  ProductsResponse,
  PublicSupermarketResponse,
  PublicSupermarketsResponse,
  PushStatusResponse,
  ReportsResponse,
  SaleDetail,
  SaleItemReturnResult,
  SaleReturnDetail,
  SalesResponse,
  MovementStaffResponse,
  MyStoreAccountsResponse,
  StockAdjustmentRequest,
  StockAdjustmentResponse,
  StockMovementsResponse,
  StockResponse,
  Supermarket,
  SupermarketDetailResponse,
  SupermarketsResponse,
  SupermarketsSummaryResponse,
  SystemInfoResponse,
  UpdateProductRequest,
  User,
  UsersResponse,
} from "@/types/api";

const BASE_URL =
  typeof window === "undefined"
    ? (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000")
    : "";

export class ApiError extends Error {
  constructor(
    public message: string,
    public status: number,
    public body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function errorMessageFromBody(body: unknown, fallback: string): string {
  if (typeof body !== "object" || body === null) return fallback;

  const record = body as Record<string, unknown>;
  if (typeof record.detail === "string" && record.detail.trim()) {
    return record.detail;
  }
  if (typeof record.message === "string" && record.message.trim()) {
    return record.message;
  }

  const messages: string[] = [];
  for (const [field, value] of Object.entries(record)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string") {
          messages.push(field === "detail" ? item : `${field}: ${item}`);
        }
      }
    } else if (typeof value === "string") {
      messages.push(`${field}: ${value}`);
    }
  }

  return messages.length > 0 ? messages.join(" ") : fallback;
}

// Single-flight refresh promise so concurrent 401s share one refresh call.
let refreshInFlight: Promise<{ access: string; user?: AuthUser } | null> | null =
  null;

export async function refreshAccessToken(): Promise<{
  access: string;
  user?: AuthUser;
} | null> {
  if (typeof window === "undefined") return null;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${BASE_URL}/api/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ clientKind: detectSessionClientKind() }),
        cache: "no-store",
      });
      if (!res.ok) {
        clearAccessToken();
        return null;
      }
      const data = (await res.json()) as { access?: string; user?: AuthUser };
      if (!data.access) {
        clearAccessToken();
        return null;
      }
      setAccessToken(data.access);
      return { access: data.access, user: data.user };
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

interface RequestConfig extends RequestInit {
  skipAuth?: boolean;
  _retried?: boolean;
  bypassCache?: boolean;
}

const GET_CACHE_TTL_MS = 8_000;
const getResponseCache = new Map<string, { expiresAt: number; data: unknown }>();
const getInFlight = new Map<string, Promise<unknown>>();
// Bumped on every write so a GET that started before the write can never
// repopulate the cache with pre-write data when it resolves later.
let cacheEpoch = 0;

export function invalidateApiCache() {
  cacheEpoch += 1;
  getResponseCache.clear();
  getInFlight.clear();
}

async function performRequest<T>(path: string, init?: RequestConfig): Promise<T> {
  const url = `${BASE_URL}${path}`;
  const headers = new Headers(init?.headers ?? {});
  if (!headers.has("Accept")) headers.set("Accept", "application/json");

  if (!init?.skipAuth) {
    const token = getAccessToken();
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  const res = await fetch(url, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers,
  });

  if (res.status === 401 && !init?.skipAuth && !init?._retried && typeof window !== "undefined") {
    const refreshed = await refreshAccessToken();
    if (refreshed?.access) {
      const retryHeaders = new Headers(init?.headers ?? {});
      if (!retryHeaders.has("Accept")) retryHeaders.set("Accept", "application/json");
      retryHeaders.set("Authorization", `Bearer ${refreshed.access}`);
      return performRequest<T>(path, {
        ...init,
        headers: retryHeaders,
        _retried: true,
      });
    }
  }

  if (!res.ok) {
    const fallback = `Request failed (${res.status})`;
    let detail = fallback;
    let body: unknown;
    try {
      body = await res.json();
      detail = errorMessageFromBody(body, fallback);
    } catch {
      body = null;
    }
    throw new ApiError(detail, res.status, body);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

async function request<T>(path: string, init?: RequestConfig): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const isGet = method === "GET";

  if (!isGet) {
    cacheEpoch += 1;
    getResponseCache.clear();
    getInFlight.clear();
    return performRequest<T>(path, init);
  }

  if (typeof window !== "undefined" && !init?.bypassCache) {
    const cached = getResponseCache.get(path);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
    const existing = getInFlight.get(path);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const epoch = cacheEpoch;
  const promise = performRequest<T>(path, init)
    .then((data) => {
      if (typeof window !== "undefined" && epoch === cacheEpoch) {
        getResponseCache.set(path, {
          expiresAt: Date.now() + GET_CACHE_TTL_MS,
          data,
        });
      }
      return data;
    })
    .finally(() => {
      if (getInFlight.get(path) === promise) {
        getInFlight.delete(path);
      }
    });

  if (typeof window !== "undefined") {
    getInFlight.set(path, promise);
  }
  return promise;
}

function queryString(options?: ListOptions): string {
  const params = new URLSearchParams();
  if (options?.search) params.set("search", options.search);
  if (options?.categoryId) params.set("categoryId", options.categoryId);
  if (options?.supermarketId)
    params.set("supermarketId", options.supermarketId);
  if (options?.status) params.set("status", options.status);
  if (options?.method) params.set("method", options.method);
  if (options?.type) params.set("type", options.type);
  if (options?.role) params.set("role", options.role);
  if (options?.productId) params.set("productId", options.productId);
  if (options?.lowStock) params.set("lowStock", "true");
  if (options?.stock) params.set("stock", options.stock);
  if (options?.maxQuantity !== undefined)
    params.set("maxQuantity", String(options.maxQuantity));
  if (options?.sort) params.set("sort", options.sort);
  if (options?.includeInactive) params.set("includeInactive", "true");
  if (options?.start) params.set("start", options.start);
  if (options?.end) params.set("end", options.end);
  if (options?.page) params.set("page", String(options.page));
  if (options?.take) params.set("take", String(options.take));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

/* ------------------------------------------------------------------ */
/* Auth                                                               */
/* ------------------------------------------------------------------ */

const DEVICE_ID_KEY = "sz_device_id";

/** Stable per-browser device id sent at sign-in for new-device alerts. */
export function getOrCreateDeviceId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const created =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `device-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return null;
  }
}

export async function loginRequest(
  username: string,
  password: string,
  supermarketId: string,
): Promise<LoginResponse> {
  return request<LoginResponse>("/api/auth/login", {
    method: "POST",
    skipAuth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username,
      password,
      supermarketId,
      deviceId: getOrCreateDeviceId(),
      clientKind: detectSessionClientKind(),
    }),
  });
}

export async function adminLoginRequest(
  username: string,
  password: string,
): Promise<LoginResponse> {
  return request<LoginResponse>("/api/auth/admin-login", {
    method: "POST",
    skipAuth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username,
      password,
      deviceId: getOrCreateDeviceId(),
      clientKind: detectSessionClientKind(),
    }),
  });
}

export async function logoutRequest(): Promise<void> {
  try {
    await request("/api/auth/logout", { method: "POST", skipAuth: true });
  } finally {
    clearAccessToken();
  }
}

export async function fetchMe(): Promise<{ user: AuthUser }> {
  return request<{ user: AuthUser }>("/api/auth/me", { bypassCache: true });
}

export async function updateMe(input: {
  full_name?: string;
  email?: string;
  phone?: string;
  address?: string;
  current_password?: string;
  new_password?: string;
}): Promise<{ user: AuthUser }> {
  return request<{ user: AuthUser }>("/api/auth/me", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function uploadProfileImage(file: File): Promise<{
  profile_image_available: boolean;
  profile_image_url: string;
  updatedAt: string;
}> {
  const formData = new FormData();
  formData.append("file", file);
  return request<{
    profile_image_available: boolean;
    profile_image_url: string;
    updatedAt: string;
  }>("/api/auth/me/image", {
    method: "POST",
    body: formData,
  });
}

export async function deleteProfileImage(): Promise<{
  profile_image_available: boolean;
}> {
  return request<{ profile_image_available: boolean }>("/api/auth/me/image", {
    method: "DELETE",
  });
}

export async function fetchPublicSupermarkets(): Promise<PublicSupermarketsResponse> {
  return request<PublicSupermarketsResponse>("/api/supermarkets", { skipAuth: true });
}

/* ------------------------------------------------------------------ */
/* Notifications                                                      */
/* ------------------------------------------------------------------ */

export async function fetchNotifications(
  limit = 30,
): Promise<NotificationsResponse> {
  return request<NotificationsResponse>(
    `/api/notifications?limit=${limit}`,
    { bypassCache: true },
  );
}

export async function markNotificationRead(id: string): Promise<void> {
  await request("/api/notifications/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  await request("/api/notifications/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ all: true }),
  });
}

export async function deleteNotification(id: string): Promise<void> {
  await request(`/api/notifications?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function clearAllNotifications(): Promise<void> {
  await request("/api/notifications?all=true", { method: "DELETE" });
}

export async function fetchNotificationTestStatus(): Promise<{
  enabled: boolean;
}> {
  return request<{ enabled: boolean }>("/api/notifications/test", {
    bypassCache: true,
  });
}

export async function sendTestNotification(): Promise<{
  recipients: number;
  pushSent?: number;
}> {
  return request<{ ok: boolean; recipients: number; pushSent?: number }>(
    "/api/notifications/test",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    },
  );
}

/* ------------------------------------------------------------------ */
/* Web Push device subscriptions                                      */
/* ------------------------------------------------------------------ */

export async function fetchPushStatus(): Promise<PushStatusResponse> {
  return request<PushStatusResponse>("/api/push/status", { bypassCache: true });
}

export async function subscribePushDevice(subscription: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}): Promise<void> {
  await request("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription }),
  });
}

export async function unsubscribePushDevice(endpoint: string): Promise<void> {
  await request("/api/push/unsubscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint }),
  });
}

/** Tell other administrators that store/POS settings changed (settings are
 * stored client-side; this reports the change for the admin bell). */
export async function reportSettingsChanged(input: {
  summary: string;
  supermarketId?: string | null;
}): Promise<void> {
  await request("/api/settings/changed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function fetchPublicSupermarket(
  id: string,
): Promise<PublicSupermarketResponse> {
  return request<PublicSupermarketResponse>(
    `/api/supermarkets/${encodeURIComponent(id)}`,
    { skipAuth: true },
  );
}

/** Gateway QR for one supermarket's public sign-in URL (admin, or the store's manager). */
export async function fetchSupermarketLoginQr(
  id: string,
): Promise<{ url: string; svg: string }> {
  return request<{ url: string; svg: string }>(
    `/api/supermarkets/${encodeURIComponent(id)}/login-qr`,
    { bypassCache: true },
  );
}

/* ------------------------------------------------------------------ */
/* Products & Barcodes                                                */
/* ------------------------------------------------------------------ */

export async function fetchProducts(
  options?: ListOptions,
): Promise<ProductsResponse> {
  return request<ProductsResponse>(`/api/products${queryString(options)}`);
}

export async function fetchProductDetail(id: string): Promise<ProductDetail> {
  return request<ProductDetail>(`/api/products/${encodeURIComponent(id)}`);
}

export async function createProduct(
  input: CreateProductRequest,
): Promise<Product> {
  return request<Product>("/api/products", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function updateProduct(
  id: string,
  input: UpdateProductRequest,
): Promise<Product> {
  return request<Product>(`/api/products/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function deleteProduct(id: string): Promise<{ detail: string }> {
  return request<{ detail: string }>(`/api/products/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function addProductStock(
  id: string,
  input: { quantity: number },
): Promise<{ detail: string; quantity: number; barcodesGenerated: number }> {
  return request<{
    detail: string;
    quantity: number;
    barcodesGenerated: number;
  }>(`/api/products/${encodeURIComponent(id)}/stock`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function uploadProductImage(
  id: string,
  file: File,
): Promise<{
  id: string;
  image_available: boolean;
  imageName: string;
  imageContentType: string;
  updatedAt: string;
}> {
  const formData = new FormData();
  formData.append("file", file);
  return request(`/api/products/${encodeURIComponent(id)}/image`, {
    method: "POST",
    body: formData,
  });
}

export async function deleteProductImage(
  id: string,
): Promise<{ id: string; image_available: boolean; updatedAt: string }> {
  return request(`/api/products/${encodeURIComponent(id)}/image`, {
    method: "DELETE",
  });
}

export async function lookupBarcode(
  barcode: string,
): Promise<BarcodeLookupResponse> {
  return request<BarcodeLookupResponse>(
    `/api/barcodes/lookup?barcode=${encodeURIComponent(barcode)}`,
  );
}

export async function fetchAllBarcodes(
  supermarketId?: string,
): Promise<AllBarcodesResponse> {
  const query = supermarketId
    ? `?supermarketId=${encodeURIComponent(supermarketId)}`
    : "";
  return request<AllBarcodesResponse>(`/api/barcodes${query}`);
}

export async function deleteProductBarcodeLabel(
  id: string,
): Promise<{ detail: string }> {
  return request<{ detail: string }>(`/api/barcodes/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

/* ------------------------------------------------------------------ */
/* Categories                                                         */
/* ------------------------------------------------------------------ */

export async function fetchCategories(
  options?: ListOptions,
): Promise<CategoriesResponse> {
  return request<CategoriesResponse>(`/api/categories${queryString(options)}`);
}

export async function createCategory(input: {
  name: string;
  description?: string;
  supermarketId?: string | null;
}): Promise<Category> {
  return request<Category>("/api/categories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function updateCategory(
  id: string,
  input: { name?: string; description?: string; supermarketId?: string | null },
): Promise<Category> {
  return request<Category>(`/api/categories/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function deleteCategory(id: string): Promise<{ detail: string }> {
  return request<{ detail: string }>(`/api/categories/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

/* ------------------------------------------------------------------ */
/* Users                                                              */
/* ------------------------------------------------------------------ */

export async function fetchUsers(options?: ListOptions): Promise<UsersResponse> {
  return request<UsersResponse>(`/api/users${queryString(options)}`);
}

export async function createUser(input: {
  username: string;
  email: string;
  full_name: string;
  phone: string;
  address?: string;
  role: string;
  password: string;
  supermarketId?: string | null;
}): Promise<User> {
  return request<User>("/api/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function updateUser(
  id: string,
  input: {
    username?: string;
    email?: string;
    phone?: string;
    address?: string;
    role?: string;
    is_active?: boolean;
    unlockAccount?: boolean;
    lockAccount?: boolean;
    full_name?: string;
    password?: string;
    supermarketId?: string | null;
  },
): Promise<User> {
  return request<User>(`/api/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function deleteUser(id: string): Promise<{ detail: string }> {
  return request<{ detail: string }>(`/api/users/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

/* ------------------------------------------------------------------ */
/* Supermarkets (admin)                                               */
/* ------------------------------------------------------------------ */

export async function fetchSupermarkets(
  search?: string,
): Promise<SupermarketsResponse> {
  const query = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
  return request<SupermarketsResponse>(`/api/admin/supermarkets${query}`);
}

export async function fetchSupermarket(
  id: string,
): Promise<SupermarketDetailResponse> {
  return request<SupermarketDetailResponse>(
    `/api/admin/supermarkets/${encodeURIComponent(id)}`,
  );
}

export async function createSupermarket(input: {
  name: string;
  location: string;
  phone: string;
}): Promise<Supermarket> {
  return request<Supermarket>("/api/admin/supermarkets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function updateSupermarket(
  id: string,
  input: {
    name?: string;
    location?: string;
    phone?: string;
    subscriptionStartAt?: string | null;
    subscriptionEndAt?: string | null;
    subscriptionBonusDays?: number | null;
  },
): Promise<Supermarket> {
  return request<Supermarket>(
    `/api/admin/supermarkets/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
}

export async function deleteSupermarket(
  id: string,
): Promise<{ detail: string }> {
  return request<{ detail: string }>(
    `/api/admin/supermarkets/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export async function fetchSupermarketsSummary(): Promise<SupermarketsSummaryResponse> {
  return request<SupermarketsSummaryResponse>(
    "/api/admin/supermarkets/summary",
  );
}

export async function fetchMySupermarket(): Promise<Supermarket | null> {
  try {
    const response = await request<{ supermarket: Supermarket }>(
      "/api/supermarkets/me",
    );
    return response.supermarket;
  } catch {
    return null;
  }
}

export async function uploadSupermarketImage(
  id: string,
  file: File,
): Promise<{ id: string; image_available: boolean; updatedAt: string }> {
  const formData = new FormData();
  formData.append("file", file);
  return request(`/api/admin/supermarkets/${encodeURIComponent(id)}/image`, {
    method: "POST",
    body: formData,
  });
}

export async function deleteSupermarketImage(
  id: string,
): Promise<{ id: string; image_available: boolean; updatedAt: string }> {
  return request(`/api/admin/supermarkets/${encodeURIComponent(id)}/image`, {
    method: "DELETE",
  });
}

/** Manager-only: update own store's phone/location (name stays admin-only). */
export async function updateMySupermarket(input: {
  phone?: string;
  location?: string;
}): Promise<Supermarket> {
  const response = await request<{ supermarket: Supermarket }>(
    "/api/supermarkets/me",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  return response.supermarket;
}

/** Manager-only: the manager/marketmaster accounts of the manager's store. */
export async function fetchMyStoreAccounts(): Promise<MyStoreAccountsResponse> {
  return request<MyStoreAccountsResponse>("/api/supermarkets/me/accounts");
}

/* ------------------------------------------------------------------ */
/* Sales & Checkout                                                   */
/* ------------------------------------------------------------------ */

export async function fetchSales(options?: ListOptions): Promise<SalesResponse> {
  return request<SalesResponse>(`/api/sales${queryString(options)}`);
}

export async function fetchSaleDetail(id: string): Promise<SaleDetail> {
  return request<SaleDetail>(`/api/sales/${encodeURIComponent(id)}`);
}

export async function updateSaleStatus(
  id: string,
  status: string,
): Promise<SaleDetail> {
  return request<SaleDetail>(`/api/sales/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
}

/** Receipt lookup for returns: resolves a control number to its sale. */
export async function lookupSaleForReturn(
  controlNumber: string,
): Promise<SaleReturnDetail> {
  return request<SaleReturnDetail>(
    `/api/sales/return?controlNumber=${encodeURIComponent(controlNumber)}`,
    { bypassCache: true },
  );
}

/** Return detail of one sale: items, sold labels, per-line returned state. */
export async function fetchSaleReturnDetail(
  id: string,
): Promise<SaleReturnDetail> {
  return request<SaleReturnDetail>(
    `/api/sales/${encodeURIComponent(id)}/return`,
    { bypassCache: true },
  );
}

/** Put one scanned sale line back in stock. */
export async function returnSaleItem(
  saleId: string,
  saleItemId: string,
  barcode: string,
): Promise<SaleItemReturnResult> {
  return request<SaleItemReturnResult>(
    `/api/sales/${encodeURIComponent(saleId)}/return`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ saleItemId, barcode }),
    },
  );
}

export interface CheckoutPayload {
  items?: Array<{ productId: string; quantity: number; price?: number }>;
  /** Exact stock-unit barcodes scanned by the market POS camera. */
  barcodes?: string[];
  customerFullName?: string;
  customerEmail?: string;
  customerPhone?: string;
  customerAddress?: string;
  paymentMethod: "cash" | "mobile_money" | "card" | "bank_transfer";
  discount?: number;
  idempotencyKey?: string;
}

export interface CheckoutResponse {
  sale: {
    id: string;
    customerFullName: string;
    customerEmail: string;
    paymentMethod: string;
    status: string;
    subtotal: number;
    discount: number;
    grandTotal: number;
    paymentStatus: string;
    controlNumber: string;
    createdAt: string;
  };
  receipt: string;
}

export async function submitCheckout(
  payload: CheckoutPayload,
): Promise<CheckoutResponse> {
  return request<CheckoutResponse>("/api/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function fetchStock(
  supermarketId?: string,
): Promise<StockResponse> {
  const query = supermarketId
    ? `?supermarketId=${encodeURIComponent(supermarketId)}`
    : "";
  return request<StockResponse>(`/api/stock${query}`);
}

export async function fetchStockMovements(
  options?: ListOptions & { performedById?: string },
): Promise<StockMovementsResponse> {
  const params = new URLSearchParams(queryString(options).replace(/^\?/, ""));
  if (options?.performedById) {
    params.set("performedById", options.performedById);
  }
  const qs = params.toString();
  return request<StockMovementsResponse>(
    `/api/stock/movements${qs ? `?${qs}` : ""}`,
  );
}

/** Assigned managers/marketmasters for the movements staff filter. */
export async function fetchMovementStaff(
  supermarketId?: string,
): Promise<MovementStaffResponse> {
  const qs = supermarketId
    ? `?supermarketId=${encodeURIComponent(supermarketId)}`
    : "";
  return request<MovementStaffResponse>(
    `/api/stock/movements/staff${qs}`,
  );
}

export async function adjustStockByBarcode(
  input: StockAdjustmentRequest,
): Promise<StockAdjustmentResponse> {
  return request<StockAdjustmentResponse>("/api/stock/movements", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

/* ------------------------------------------------------------------ */
/* Payments                                                           */
/* ------------------------------------------------------------------ */

export async function fetchPayments(
  options?: ListOptions,
): Promise<PaymentsResponse> {
  return request<PaymentsResponse>(`/api/payments${queryString(options)}`);
}

export async function updatePaymentStatus(
  id: string,
  status: "confirmed" | "pending" | "failed" | "refunded",
): Promise<Payment> {
  return request<Payment>(`/api/payments/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
}

/* ------------------------------------------------------------------ */
/* Dashboard, Reports & System Settings                               */
/* ------------------------------------------------------------------ */

export async function fetchDashboard(
  range: DashboardRange,
  supermarketId?: string,
): Promise<DashboardOverview> {
  const scope = supermarketId
    ? `&supermarketId=${encodeURIComponent(supermarketId)}`
    : "";
  return request<DashboardOverview>(
    `/api/dashboard/overview?range=${encodeURIComponent(range)}${scope}`,
  );
}

export async function fetchReports(
  range: DashboardRange,
): Promise<ReportsResponse> {
  return request<ReportsResponse>(
    `/api/reports?range=${encodeURIComponent(range)}`,
  );
}

export async function fetchSystemInfo(): Promise<SystemInfoResponse> {
  return request<SystemInfoResponse>("/api/settings");
}

/* ------------------------------------------------------------------ */
/* Stock adjustments                                                    */
/* ------------------------------------------------------------------ */

export async function submitStockAdjustment(input: {
  productId: string;
  reason: "DAMAGED" | "LOST" | "EXPIRED" | "COUNT" | "ADJUSTMENT_IN" | "ADJUSTMENT_OUT";
  quantity: number;
  notes?: string;
}) {
  return request<{
    product: { id: string; name: string; quantity: number };
    movementId: string;
    delta: number;
    reason: string;
  }>("/api/stock/adjustments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}
