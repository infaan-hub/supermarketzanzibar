// API response & request types for the Supermarket Zanzibar full-stack app.

export interface Pagination {
  page: number;
  take: number;
  total: number;
  pages: number;
}

// ---- Auth ------------------------------------------------------------------

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  full_name: string;
  phone: string;
  address: string;
  role: string;
  is_active: boolean;
  last_login: string | null;
  created_at: string;
  profile_image_available?: boolean;
  profile_image_url?: string | null;
  supermarket_id?: string | null;
}

export interface LoginResponse {
  access: string;
  refresh: string;
  user: AuthUser;
}

// ---- Notifications -----------------------------------------------------------

export interface AppNotification {
  id: string;
  supermarketId: string | null;
  type: string;
  severity: string;
  title: string;
  body: string;
  linkPath: string | null;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsResponse {
  notifications: AppNotification[];
  unreadCount: number;
}

export interface PushStatusResponse {
  enabled: boolean;
  publicKey: string | null;
  subscribed: boolean;
}

// ---- Products --------------------------------------------------------------

/** Printed barcode card size in millimetres. */
export type BarcodeLabelSize = "30x20" | "40x25";

export interface ProductCategory {
  id: string;
  name: string;
}

export interface ProductBarcodeItem {
  id: string;
  barcode: string;
  barcodeType: string;
  unitId: string | null;
  quantityMultiplier: string;
  isPrimary: boolean;
  createdAt: string;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  price: number | string;
  costPrice?: number | string;
  quantity: number;
  barcode?: string | null;
  /** Printed card size for this product's barcode labels. */
  barcodeLabelSize?: BarcodeLabelSize;
  sourceBarcode?: string | null;
  description?: string | null;
  isActive?: boolean;
  category: ProductCategory | null;
  supermarketId?: string | null;
  image_available: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface ProductStockMovementSummary {
  id: string;
  quantity: number;
  movementType: string;
  date: string;
  saleId: string | null;
}

export interface ProductDetail extends Product {
  costPrice: number | string;
  isActive: boolean;
  updatedAt: string;
  supermarket?: { id: string; name: string } | null;
  barcodes: ProductBarcodeItem[];
  recentMovements: ProductStockMovementSummary[];
}

export interface ProductsResponse {
  products: Product[];
  pagination: Pagination;
}

export interface CreateProductRequest {
  name: string;
  sourceBarcode?: string;
  barcode?: string;
  price: number | string;
  costPrice?: number | string;
  quantity?: number;
  categoryId?: string | null;
  supermarketId?: string | null;
  description?: string;
}

export interface UpdateProductRequest {
  name?: string;
  price?: number | string;
  costPrice?: number | string;
  categoryId?: string | null;
  /** Owning supermarket (admin only; a product must always belong to one). */
  supermarketId?: string | null;
  description?: string;
  isActive?: boolean;
  /** Printed barcode card size (admin only). */
  barcodeLabelSize?: BarcodeLabelSize;
}

// ---- Barcodes --------------------------------------------------------------

export interface BarcodeLookupResponse {
  barcode: string;
  barcodeType: string;
  source: "product_barcodes" | "product";
  packaging: {
    unitId: string;
    quantityMultiplier: number;
    isPrimary: boolean;
  };
  product: {
    id: string;
    name: string;
    slug: string;
    category: ProductCategory | null;
    unitPrice: string;
    price: string;
    stock: number;
    isActive: boolean;
  };
  price: string;
  stock: number;
  availableUnits: number;
  inStock: boolean;
  isSold?: boolean;
}

export interface BulkBarcodeItem {
  id: string;
  productId: string;
  productName: string;
  categoryName: string | null;
  supermarket?: {
    id: string;
    name: string;
    location: string;
    phone: string;
    image_url: string | null;
  } | null;
  price: number;
  stock: number;
  barcode: string;
  barcodeLabelSize?: BarcodeLabelSize;
  barcodeType: string;
  unitId: string;
  quantityMultiplier: number;
  isPrimary: boolean;
}

export interface AllBarcodesResponse {
  barcodes: BulkBarcodeItem[];
}

// ---- Categories ------------------------------------------------------------

export interface Category {
  id: string;
  name: string;
  description: string;
  productCount: number;
  /** Owning supermarket id, or null for a platform-wide category. */
  supermarketId?: string | null;
  image_available: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CategoriesResponse {
  categories: Category[];
  pagination: Pagination;
}

// ---- Users -----------------------------------------------------------------

export interface User {
  id: string;
  username: string;
  email: string;
  phone: string;
  full_name: string;
  address?: string;
  role: string;
  is_active: boolean;
  failedLoginAttempts?: number;
  loginLockedAt?: string | null;
  supermarketId?: string | null;
  lastLogin?: string | null;
  createdAt: string;
}

export interface UsersResponse {
  users: User[];
  pagination: Pagination;
}

// ---- Supermarkets ----------------------------------------------------------

export interface Supermarket {
  id: string;
  name: string;
  location: string;
  phone: string;
  image_available: boolean;
  image_url: string | null;
  createdAt: string;
  updatedAt: string;
  managersCount: number;
  marketmastersCount: number;
  managerLimit: number;
  marketmasterLimit: number;
  subscriptionStartAt: string | null;
  subscriptionEndAt: string | null;
  subscriptionBonusDays: number;
}

export interface SupermarketsResponse {
  supermarkets: Supermarket[];
}

/** Public display fields exposed to signed-out visitors (picker & login). */
export interface PublicSupermarket {
  id: string;
  name: string;
  location: string;
  phone: string;
  image_available: boolean;
  image_url: string | null;
}

export interface PublicSupermarketsResponse {
  supermarkets: PublicSupermarket[];
}

export interface PublicSupermarketResponse {
  supermarket: PublicSupermarket;
}

export interface SupermarketStaffMember {
  id: string;
  username: string;
  email: string;
  phone: string;
  full_name: string;
  role: string;
  is_active: boolean;
  createdAt: string;
}

export interface SupermarketDetailResponse {
  supermarket: Supermarket;
  managers: SupermarketStaffMember[];
  marketmasters: SupermarketStaffMember[];
}

/** Team list on the manager settings page (own store only, read-only). */
export interface MyStoreAccountMember extends SupermarketStaffMember {
  last_login: string | null;
  is_current_user: boolean;
}

export interface MyStoreAccountsResponse {
  supermarketId: string;
  managers: MyStoreAccountMember[];
  marketmasters: MyStoreAccountMember[];
}

export interface SupermarketSummaryRow extends Supermarket {
  productsCount: number;
  salesOrders: number;
  salesRevenue: number;
  movementsIn: number;
  movementsOut: number;
}

export interface SupermarketsSummaryResponse {
  supermarkets: SupermarketSummaryRow[];
  totals: {
    supermarkets: number;
    managers: number;
    marketmasters: number;
    products: number;
    salesOrders: number;
    salesRevenue: number;
    movementsIn: number;
    movementsOut: number;
  };
  managerLimit: number;
  marketmasterLimit: number;
}

// ---- Sales -----------------------------------------------------------------

export interface SaleItem {
  id?: string;
  productId: string;
  productName: string;
  barcode?: string | null;
  price: number | string;
  quantity: number;
  lineTotal: number | string;
}

export interface Sale {
  id: string;
  customerFullName?: string;
  customerEmail?: string;
  customerPhone?: string;
  itemsCount?: number;
  /** Lines already returned to stock (0 = none, itemsCount = fully returned). */
  returnedLines?: number;
  totalAmount: number | string;
  discount: number | string;
  grandTotal: number | string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  controlNumber?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaleDetail {
  id: string;
  status: string;
  paymentMethod: string;
  paymentConfirmed: boolean;
  subtotal: number;
  discount: number;
  grandTotal: number;
  customerFullName: string;
  customerEmail: string;
  customerPhone: string;
  customerAddress: string;
  deliveryLocation: string | null;
  createdAt: string;
  updatedAt: string;
  payment: {
    id: string;
    controlNumber: string;
    paymentMethod: string;
    status: string;
    confirmedBy: string | null;
    createdAt: string;
  } | null;
  items: SaleItem[];
}

export interface SalesResponse {
  sales: Sale[];
  pagination: Pagination;
}

// ---- Sale returns / refunds -------------------------------------------------

export interface SaleReturnItem {
  id: string;
  productId: string;
  productName: string;
  barcode: string | null;
  price: number;
  quantity: number;
  lineTotal: number;
  /** Unit labels sold in this sale for the product (scan any of them). */
  soldBarcodes: string[];
  /** True when this line was already put back in stock. */
  returned: boolean;
}

export interface SaleReturnDetail {
  id: string;
  status: string;
  paymentStatus: string | null;
  paymentMethod: string;
  controlNumber: string | null;
  customerFullName: string;
  customerPhone: string;
  customerEmail: string;
  customerAddress: string;
  subtotal: number;
  discount: number;
  grandTotal: number;
  createdAt: string;
  updatedAt: string;
  items: SaleReturnItem[];
  allReturned: boolean;
  isCancelled: boolean;
  /** True when at least one line can still be returned. */
  returnable: boolean;
}

export interface SaleItemReturnResult {
  saleItemId: string;
  productId: string;
  productName: string;
  quantity: number;
  productQuantity: number;
  saleFullyReturned: boolean;
}

// ---- Stock & Movements -----------------------------------------------------

export interface StockItem {
  productId: string;
  productName: string;
  barcode: string;
  category: { id: string; name: string } | null;
  quantity: number;
  price: number;
  costPrice: number;
  lowStockThreshold: number;
  reorderLevel: number;
}

export interface StockResponse {
  stock: StockItem[];
}

export interface StockAdjustmentRequest {
  barcode: string;
  movementType: "IN" | "OUT";
  quantity?: number;
}

export interface StockAdjustmentResponse {
  movement: {
    id: string;
    productId: string;
    quantity: number;
    movementType: "IN" | "OUT";
    date: string;
  };
  product: {
    id: string;
    name: string;
    barcode: string;
    quantity: number;
    unitId: string;
    quantityMultiplier: number;
  };
  packages: number;
  units: number;
}

export interface StockMovementRow {
  id: string;
  productId: string;
  productName: string;
  barcode: string;
  category: string | null;
  /** Owning store (useful when an admin views the all-stores ledger). */
  supermarketName?: string | null;
  movementType: string;
  quantity: number;
  unitPrice?: number;
  /** Product cost price at read time. */
  unitCost?: number;
  /** Quantity x unit cost for this movement. */
  cost?: number;
  /** Sale line revenue less cost and allocated discount; null for non-sales. */
  profit?: number | null;
  /** Sale-level discount allocated to this movement's line. */
  discount?: number;
  /** Current on-hand stock for the product. */
  stock?: number;
  performedBy?: {
    id: string;
    name: string;
    role?: string;
    supermarketId: string | null;
    supermarketName?: string | null;
  } | null;
  saleId: string | null;
  date: string;
}

export interface StockMovementsResponse {
  movements: StockMovementRow[];
  summary: {
    totalIn: number;
    totalOut: number;
    netChange: number;
  };
  pagination: Pagination;
}

/** One assignable manager/marketmaster for the movements staff filter. */
export interface MovementStaffOption {
  id: string;
  name: string;
  username: string;
  role: string;
  supermarketId: string | null;
  supermarketName: string | null;
}

export interface MovementStaffResponse {
  staff: MovementStaffOption[];
}

// ---- Payments --------------------------------------------------------------

export interface Payment {
  id: string;
  saleId: string;
  controlNumber: string;
  amount: number;
  paymentMethod: string;
  status: string;
  customerName: string;
  saleStatus: string;
  confirmedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentsResponse {
  payments: Payment[];
  summary: {
    totalConfirmedAmount: number;
    confirmedCount: number;
    pendingAmount: number;
    pendingCount: number;
  };
  pagination: Pagination;
}

// ---- Reports (Z-Report & Profit Analytics) ---------------------------------

export interface RoleMemberReportRow {
  id: string;
  username: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  roleLabel: string;
  isActive: boolean;
  lastLogin: string | null;
  salesProcessedCount: number;
  salesRevenueAmount: number;
  stockMovementsCount: number;
  stockUnitsMoved: number;
  auditActionsCount: number;
  lastActionSummary: string | null;
}

export interface RoleActivityReport {
  role: string;
  roleLabel: string;
  description: string;
  totalUsers: number;
  activeUsers: number;
  signedInPeriodCount: number;
  salesProcessedCount: number;
  salesRevenueAmount: number;
  stockMovementsCount: number;
  stockUnitsMoved: number;
  auditActionsCount: number;
  members: RoleMemberReportRow[];
}

export interface ReportsResponse {
  generatedAt: string;
  timeZone: string;
  range: DashboardRangeSummary;
  financials: {
    grossRevenue: number;
    subtotalRevenue: number;
    discountsGiven: number;
    costOfGoodsSold: number;
    grossProfit: number;
    grossMarginPercent: number;
    confirmedOrders: number;
    cancelledOrders: number;
    averageOrderValue: number;
    unitsSold: number;
  };
  paymentBreakdown: Array<{
    method: string;
    orders: number;
    amount: number;
    share: number;
  }>;
  topProfitProducts: Array<{
    productId: string;
    name: string;
    barcode: string;
    unitsSold: number;
    revenue: number;
    cogs: number;
    profit: number;
    marginPercent: number;
  }>;
  slowMovingProducts: Array<{
    productId: string;
    name: string;
    barcode: string;
    category: string | null;
    stock: number;
    stockValue: number;
    unitsSold: number;
  }>;
  roleReports?: RoleActivityReport[];
}

// ---- System Diagnostics (Settings) -----------------------------------------

export interface SystemInfoResponse {
  timeZone: string;
  smtpConfigured: boolean;
  nodeEnv: string;
  defaultLowStockThreshold: number;
  defaultReorderLevel: number;
  databaseConnected: boolean;
}

// ---- Dashboard -------------------------------------------------------------

export type DashboardRange = "today" | "week" | "month" | "year";

export interface DashboardMetricDelta {
  current: number;
  previous: number;
  change: number;
  changePercent: number | null;
  direction: "up" | "down" | "flat" | "new";
}

export interface DashboardRangeSummary {
  key: DashboardRange;
  label: string;
  contextLabel: string;
  comparisonLabel: string;
  start: string;
  end: string;
  previousStart: string;
  previousEnd: string;
}

export interface DashboardTrendPoint {
  bucket: string;
  label: string;
  fullLabel: string;
  revenue: number;
  orders: number;
}

export interface DashboardTrend {
  granularity: "hour" | "day" | "month";
  points: DashboardTrendPoint[];
}

export interface DashboardPaymentMethod {
  method: string;
  orders: number;
  amount: number;
  share: number;
}

export interface DashboardInventory {
  activeProducts: number;
  totalUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
  stockValue: number;
}

export interface DashboardLowStockItem {
  id: string;
  name: string;
  barcode: string;
  category: string | null;
  quantity: number;
  threshold: number;
  price: number;
}

export interface DashboardPendingPayments {
  count: number;
  amount: number;
}

export interface DashboardRecentSale {
  id: string;
  customer: string;
  items: number;
  units: number;
  amount: number;
  paymentMethod: string;
  paymentStatus: string | null;
  status: string;
  createdAt: string;
}

export interface DashboardTopSeller {
  productId: string;
  name: string;
  quantity: number;
  revenue: number;
}

export interface DashboardStockMovement {
  id: string;
  product: string;
  type: string;
  quantity: number;
  date: string;
}

export interface DashboardProductProfitItem {
  productId: string;
  name: string;
  barcode: string;
  category: string | null;
  /** Current stock units on hand. */
  quantity: number;
  /** Selling price. */
  price: number;
  /** Unit cost. */
  costPrice: number;
  /** Selling price minus cost, per unit. */
  marginPerUnit: number;
  marginPercent: number;
  /** Units sold in the selected period. */
  unitsSold: number;
  /** Revenue from those sales (period). */
  revenue: number;
  /** Discount allocated to this product's sales in the period. */
  discountProvided: number;
  /** Profit earned in the period (units sold × current margin, minus discounts). */
  profitEarned: number;
  /** Stock value at cost (quantity × cost). */
  stockCostValue: number;
  /** Profit if all current stock sells (quantity × margin). */
  potentialProfit: number;
}

export interface DashboardProductProfitability {
  /** Top active products by potential profit. */
  items: DashboardProductProfitItem[];
  totals: {
    productsCount: number;
    stockUnits: number;
    stockCostValue: number;
    retailValue: number;
    potentialProfit: number;
    profitEarned: number;
    discountProvided: number;
  };
}

export interface DashboardMetrics {
  revenue: DashboardMetricDelta;
  orders: DashboardMetricDelta;
  averageOrderValue: DashboardMetricDelta;
}

/**
 * One registered supermarket's slice of the dashboard. Returned only for the
 * all-supermarkets admin scope so each store can be rendered with its own
 * metrics, trend, inventory, sellers, and movements.
 */
export interface DashboardSupermarketBreakdown {
  id: string;
  name: string;
  location: string;
  metrics: DashboardMetrics;
  trend: DashboardTrend;
  inventory: DashboardInventory;
  topSellers: DashboardTopSeller[];
  stockMovements: DashboardStockMovement[];
}

export interface DashboardOverview {
  generatedAt: string;
  timeZone: string;
  range: DashboardRangeSummary;
  metrics: DashboardMetrics;
  trend: DashboardTrend;
  paymentMethods: DashboardPaymentMethod[];
  inventory: DashboardInventory;
  lowStock: {
    items: DashboardLowStockItem[];
    total: number;
  };
  pendingPayments: DashboardPendingPayments;
  recentSales: DashboardRecentSale[];
  topSellers: DashboardTopSeller[];
  stockMovements: DashboardStockMovement[];
  /** Per-product selling price/cost/profit and stock values (manager view). */
  productProfitability?: DashboardProductProfitability;
  /** Per-supermarket breakdown for the all-supermarkets admin view. */
  supermarkets?: DashboardSupermarketBreakdown[];
}


// ---- Request options -------------------------------------------------------

export interface ListOptions {
  search?: string;
  categoryId?: string;
  supermarketId?: string;
  status?: string;
  method?: string;
  type?: string;
  role?: string;
  productId?: string;
  lowStock?: boolean;
  stock?: "low" | "out" | "in";
  maxQuantity?: number;
  sort?: "name" | "newest" | "oldest" | "updated";
  includeInactive?: boolean;
  start?: string;
  end?: string;
  page?: number;
  take?: number;
}
