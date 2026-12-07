# API Documentation

All protected API routes require a valid JWT access token (`Authorization: Bearer <token>`), issued via `POST /api/auth/login` and rotated with HTTP-only refresh cookies (`POST /api/auth/refresh`).


## Stock Adjustments

| Method & Endpoint | Roles | Purpose |
|---|---|---|
| `POST /api/stock/adjustments` | `INVENTORY_ROLES` | Transactional `DAMAGED`, `LOST`, `EXPIRED`, `COUNT`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT` with non-negative enforcement. |

## Core Preserved Endpoints

All existing routes remain intact and operational:
- Auth: `/api/auth/login`, `/api/auth/logout`, `/api/auth/refresh`, `/api/auth/register`, `/api/auth/me`, `/api/auth/change-password`
- Catalog & Barcodes: `/api/products`, `/api/products/[id]`, `/api/products/[id]/image`, `/api/products/[id]/barcodes`, `/api/barcodes/all`, `/api/barcodes/label`, `/api/barcodes/[code]`, `/api/categories`, `/api/categories/[id]`
- Stock & Operations: `/api/stock`, `/api/stock/movements`, `/api/stock/adjustments`, `/api/users`, `/api/users/[id]`
- Analytics & Settings: `/api/dashboard/overview`, `/api/dashboard/stats`, `/api/reports`, `/api/settings` (admin diagnostics & DB connectivity check)
