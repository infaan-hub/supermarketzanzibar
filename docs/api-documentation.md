# API Documentation

All protected API routes require a valid JWT access token (`Authorization: Bearer <token>`), issued via `POST /api/auth/login` and rotated with HTTP-only refresh cookies (`POST /api/auth/refresh`).


## Procurement, Goods Receiving & Stock Adjustments

| Method & Endpoint | Roles | Purpose |
|---|---|---|
| `GET /api/purchase-orders` | `INVENTORY_ROLES` | Lists purchase orders with supplier info, progress per line item, and receipt counts. |
| `POST /api/purchase-orders` | `MANAGER_ROLES` | Creates a multi-line supplier PO with server-calculated `Decimal` totals. |
| `GET /api/purchase-orders/[id]` | `INVENTORY_ROLES` | Detailed single PO with items and linked goods receipts. |
| `PATCH /api/purchase-orders/[id]` | `MANAGER_ROLES` | Updates PO status (`draft`, `ordered`, `partially_received`, `received`, `cancelled`). |
| `GET /api/goods-received` | `INVENTORY_ROLES` | Lists Goods Receipt Notes (GRN) with receiving actor. |
| `POST /api/goods-received` | `INVENTORY_ROLES` | Atomic goods receipt: updates PO items & PO status, increments `Product.quantity`, logs `StockMovement` + `AuditLog`. |
| `POST /api/stock/adjustments` | `INVENTORY_ROLES` | Transactional `DAMAGED`, `LOST`, `EXPIRED`, `COUNT`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT` with non-negative enforcement. |

## 4. Public Guest Storefront & Supplier Portal

| Method & Endpoint | Roles | Purpose |
|---|---|---|
| `GET /api/public/catalog` | Public (no auth) | Customer-safe active products, categories, TZS prices, and stock availability badges for `/` (omits `costPrice`, suppliers, and internal reserves). |
| `GET /api/public/products/[id]/image` | Public (no auth) | Serves product images for active storefront items. |
| `GET /api/supplier/portal` | `SUPPLIER_PORTAL_ROLES` (`supplier`, `admin`, `marketmaster`, `manager`) | Scoped supplier dashboard returning the logged-in supplier's profile, products, low-stock alerts, purchase orders, and confirmed goods receipts. |

## 5. Core Preserved Endpoints

All existing routes remain intact and operational:
- Auth: `/api/auth/login`, `/api/auth/logout`, `/api/auth/refresh`, `/api/auth/register`, `/api/auth/me`, `/api/auth/change-password`
- Catalog & Barcodes: `/api/products`, `/api/products/[id]`, `/api/products/[id]/image`, `/api/products/[id]/barcodes`, `/api/barcodes/all`, `/api/barcodes/label`, `/api/barcodes/[code]`, `/api/categories`, `/api/categories/[id]`
- Stock & Operations: `/api/stock`, `/api/stock/movements`, `/api/customers`, `/api/customers/[id]`, `/api/suppliers`, `/api/suppliers/[id]`, `/api/users`, `/api/users/[id]`
- Analytics & Settings: `/api/dashboard/overview`, `/api/dashboard/stats`, `/api/reports`, `/api/settings` (admin diagnostics & DB connectivity check)
