# Supermarket Zanzibar — Marketplace, POS & Inventory System

Full-stack multi-supermarket marketplace platform: **Point of Sale (POS)**, **Code 128 Barcode** labels & scanning, **Visual Stock Counting**, **Procurement (POs / GRN)**, and **Retail Analytics**, built with Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, and Prisma ORM on PostgreSQL.

Each supermarket is fully isolated: it has its own products, stock, sales, categories, managers (max 2), and marketmasters (max 3). Admins manage every store from `/admin/management`.

## Quick Start

1. Copy `.env.example` to `.env` and fill in `DATABASE_URL` and `JWT_SECRET`.
2. Install dependencies, generate Prisma Client, and apply additive migrations:

```bash
npm install
npx prisma generate
npx prisma migrate deploy
```

3. Start the development server:

```bash
npm run dev
```

4. If the database has zero admin accounts yet, open `/register` to create the initial **Administrator** account (first-admin bootstrap). Thereafter, admins manage staff accounts from `/users`. Every manager/marketmaster must be assigned to one supermarket.

## Authentication & RBAC

- **JWT Access Tokens** (30m) sent via `Authorization: Bearer <token>`.
- **Rotating Refresh Tokens** (7d) stored in an `HttpOnly`, `SameSite=Lax` cookie (`refresh_token`) with single-flight automatic refresh in `lib/api.ts`.
- **Roles & Multi-Portal Routing:**
  - **Guest (no login)** — Public Supermarket Storefront (`/`).
  - `admin` — **All Admin pages start with `/admin/`** (`/admin`, `/admin/management`, `/admin/pos`, `/admin/products`, `/admin/users`, `/admin/settings`, etc.). Admins can enter and manage any supermarket.
  - `marketmaster` — Market portal (`/market/*`): POS, sales, payments, customers, products, categories, barcodes — scoped to their assigned supermarket.
  - `manager` — Manager portal (`/manager/*`): inventory, stock, products, receiving goods, POS, reports — scoped to their assigned supermarket.
  - `supplier` — Dedicated **Supplier Portal (`/supplier/*`)**: `/supplier` (overview), `/supplier/products`, `/supplier/orders`, `/supplier/deliveries`, `/supplier/profile`.
  - `viewer` — read-only exploration of Dashboard, Products, and Categories.
  - `customer` — Public storefront shopper (`/`, `/dashboard`, `/orders`, `/history`, `/cart`).

## Pages

- `/` — Public Marketplace storefront with live catalog & basket
- `/dashboard` (portal dashboards at `/admin`, `/manager`, `/market`) — Analytics dashboard in the `Africa/Dar_es_Salaam` timezone, per-supermarket for admins
- `/admin/management` — Enter any supermarket to manage its products, categories, and stock (`/admin/management/:id/product`, `/admin/management/:id/category`)
- `/purchase-orders` — Multi-line supplier Purchase Orders
- `/goods-received` — Goods Receipt Notes (GRN) updating stock
- `/pos` — Unified Point of Sale (barcode scanning + idempotent atomic checkout)
- `/shopping-cart` — Dedicated basket review
- `/sales` & `/sales/[id]` — Order directory, line items, and Cancel & Restock
- `/receipt` & `/receipt/[id]` — Thermal receipt (`58mm`/`80mm`), PNG download, and WhatsApp share
- `/payments` — Payment reconciliation & approval workflow
- `/products` & `/products/[id]` — Product catalogue, editing, margin analytics, and Code 128 pack/carton barcodes
- `/categories` — Category management (per-supermarket categories plus platform categories)
- `/stock` & `/stock/movements` — Visual item camera counter, barcode `IN`/`OUT`, Damaged/Lost/Count adjustments, and CSV-exportable movement ledger
- `/barcodes` — Bulk Code 128 shelf & sticker print studio
- `/reports` — End-of-Day Z-Report & Gross Profit Analytics
- `/customers` & `/customers/[id]` — Customer directory & loyalty points
- `/suppliers` & `/suppliers/[id]` — Vendor directory & low-stock reorder queues
- `/users` — Admin user & RBAC management
- `/profile` — User profile & password management
- `/settings` — Store & POS settings + system diagnostics

## Documentation (`docs/`)

- `docs/architecture.md` — System architecture
- `docs/development-plan.md` — Execution tracker & verification log
- `docs/database-schema.md` — PostgreSQL / Prisma data model
- `docs/inventory-workflow.md` — Procurement, receiving, and stock workflow
- `docs/pos-integration.md` — Atomic idempotent POS checkout
- `docs/api-documentation.md` — REST endpoint reference
- `docs/testing.md` — Automated Vitest suites & verification checklist
- `docs/deployment.md` — Backup, non-destructive migration, production build & rollback guide

## Verification Commands

```bash
npx prisma validate
npm run typecheck
npm run lint
npm test
npm run build
```
