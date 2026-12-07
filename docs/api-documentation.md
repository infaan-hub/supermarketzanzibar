# API Documentation

All protected API routes require a valid JWT access token (`Authorization: Bearer <token>`), issued via `POST /api/auth/login` (supermarket-scoped: managers/marketmasters assigned to the given `supermarketId`) or `POST /api/auth/admin-login` (administrators only), and rotated with HTTP-only refresh cookies (`POST /api/auth/refresh`). There is no generic or public registration endpoint; accounts are created by administrators.


## Stock Adjustments

| Method & Endpoint | Roles | Purpose |
|---|---|---|
| `POST /api/stock/adjustments` | `INVENTORY_ROLES` | Transactional `DAMAGED`, `LOST`, `EXPIRED`, `COUNT`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT` with non-negative enforcement. |

## Core Preserved Endpoints

All existing routes remain intact and operational:
- Auth: `/api/auth/login` (supermarket-scoped), `/api/auth/admin-login` (admin only), `/api/auth/logout`, `/api/auth/refresh`, `/api/auth/me`, `/api/auth/change-password`
- Notifications: `/api/notifications` (list mine + unread count; managers/admins also get the overdue-pending-payment escalation sweep), `/api/notifications/read` (mark one/all read), `/api/notifications/test` (admin only, gated by `NOTIFICATION_TEST_ENABLED`: GET status / POST send test to all active accounts), `/api/settings/changed` (admin: report a settings change to other admins)
- Web Push devices: `/api/push/status` (enabled + public key + subscribed), `/api/push/subscribe`, `/api/push/unsubscribe` — active only when `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` are configured; every bell notification is mirrored as a browser push to the recipient's subscribed devices
- Public supermarkets (sign-in picker & per-supermarket login pages): `/api/supermarkets`, `/api/supermarkets/[id]`
- Catalog & Barcodes: `/api/products`, `/api/products/[id]`, `/api/products/[id]/image`, `/api/products/[id]/barcodes`, `/api/barcodes/all`, `/api/barcodes/label`, `/api/barcodes/[code]`, `/api/categories`, `/api/categories/[id]`
- Stock & Operations: `/api/stock`, `/api/stock/movements`, `/api/stock/adjustments`, `/api/users`, `/api/users/[id]`
- Analytics & Settings: `/api/dashboard/overview`, `/api/dashboard/stats`, `/api/reports`, `/api/settings` (admin diagnostics & DB connectivity check)
