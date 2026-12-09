# System Architecture — Supermarket Zanzibar Marketplace & Inventory System

## 1. Phase 1 Repository Audit Summary

### Existing Stack Verified (`E:\supermarketzanzibar`)
- **Framework:** Next.js `15.5.27` (App Router), React `19.2.0`, TypeScript `5.9.0` (`strict: true`), Tailwind CSS `4.3.3`.
- **Database:** Neon PostgreSQL via Prisma ORM `6.19.3` preserving existing Django table names (`supermarketzanzibar_*`) plus `supermarketzanzibar_productbarcode` and `refresh_token`.
- **Existing Pages (21):** `/`, `/pos`, `/shopping-cart`, `/sales`, `/sales/[id]`, `/receipt`, `/receipt/[id]`, `/payments`, `/products`, `/products/[id]`, `/categories`, `/stock`, `/stock/movements`, `/barcodes`, `/reports`, `/users`, `/profile`, `/settings`, `/login/[id]`, `/admin-admin/login`, `/unauthorized`.
- **Existing API Routes (32):** Full REST surface with JWT Bearer access tokens (30m) + rotating `HttpOnly` refresh cookies (browser: absolute 3h session; installed app: long sliding window until sign-out), single-flight client auto-refresh (`lib/api.ts`), and server-side RBAC guards (`lib/auth/request.ts`, `lib/auth/roles.ts`).
- **Existing Capabilities Preserved:** Code 128 barcode scanning/printing (`bwip-js`, `@zxing/browser`), visual camera item counter (`lib/visual-item-detection.ts`), transactional checkout with server-side DB pricing and conditional stock deduction, East Africa timezone (`Africa/Dar_es_Salaam`) analytics & Z-Reports.



---

## 2. Target High-Level Architecture

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                         Next.js 15 App Router UI                         │
│  ┌────────────────────┐              ┌────────────────────┐              │
│  │ Management Pages   │              │ POS Terminal       │              │
│  │ Dashboard, Reports,│              │ Scanner, Live Cart,│              │
│  │ Inventory           │              │ Checkout, Receipts │              │
│  └─────────┬──────────┘              └─────────┬──────────┘              │
│            │                                   │                          │
│            └────────────┬──────────────────────┘                          │
│                         ▼                                                  │
│               Typed API Client (lib/api.ts + auto-refresh)                 │
└─────────────────────────┬─────────────────────────────────────────────────┘
                          │ HTTP/JSON (Bearer)
┌─────────────────────────▼─────────────────────────────────────────────────┐
│                       Next.js Route Handlers                             │
│  • RBAC Guards (admin, manager, marketmaster, viewer, ...)     │
│  • Zod Validation + Idempotency Keys + Atomic Prisma Transactions        │
│  • Audit Logging on sensitive mutations                                  │
└─────────────────────────────────────┬────────────────────────────────────┘
                                      ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                     PostgreSQL (Neon) via Prisma ORM                     │
│  Core: User, Supermarket, Category, Product,                   │
│    ProductBarcode, Sale, SaleItem, StockMovement, Payment, RefreshToken, │
│    AuditLog                                 │
└──────────────────────────────────────────────────────────────────────────┘
```

## 3. Core Design Invariants
1. **Database Single Source of Truth:** `Product.quantity` is the stock figure; every sale, receipt, and adjustment writes through Prisma transactions.
2. **Supermarket Isolation:** every product belongs to exactly one supermarket, and store staff are scoped to their assigned supermarket server-side.
3. **Transactional Writes:** stock mutations commit atomically with their audit/movement records.
4. **Notifications:** business events persist per-recipient bell notifications (`lib/notifications.ts`) scoped to the owning supermarket; the actor's own confirmations are transient toasts only.
