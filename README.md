# Supermarket Zanzibar — Marketplace, POS & Inventory System

Full-stack multi-supermarket marketplace platform: **Point of Sale (POS)**, **Code 128 Barcode** labels & scanning, **Visual Stock Counting**, and **Retail Analytics**, built with Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, and Prisma ORM on PostgreSQL.

Each supermarket is fully isolated: it has its own products, stock, sales, categories, managers (max 2), and marketmasters (max 3). Admins manage every store from `/admin/management`.

## Quick Start

1. Copy `.env.example` to `.env` and fill in `DATABASE_URL` and `JWT_SECRET`.
2. Install dependencies, generate Prisma Client, and apply migrations:

```bash
npm install
npx prisma generate
npx prisma migrate deploy
```

3. Start the development server:

```bash
npm run dev
```

4. Administrator accounts are seeded directly in the database (there is no public registration page). Thereafter, admins manage staff accounts from `/users`. Every manager/marketmaster must be assigned to one supermarket.

## Authentication & RBAC

- **JWT Access Tokens** (30m) sent via `Authorization: Bearer <token>`.
- **Rotating Refresh Tokens** stored in an `HttpOnly`, `SameSite=Lax` cookie (`refresh_token`) with single-flight automatic refresh in `lib/api.ts`. Browser sessions expire absolutely 3 hours after sign-in; installed-app (standalone PWA) sessions use a long sliding window renewed on every refresh, so the app stays signed in until explicit sign-out.
- **Roles & Multi-Portal Routing:**
  - **Guest (no login)** — `/` is a supermarket picker: each supermarket links to its own `/login/<supermarketId>` sign-in page (its assigned managers/marketmasters only), plus an **Administrator login** at `/admin-admin/login`. Signing in lands on the role's portal home.
  - `admin` — **All Admin pages start with `/admin/`** (`/admin`, `/admin/management`, `/admin/pos`, `/admin/products`, `/admin/users`, `/admin/settings`, etc.). Admins can enter and manage any supermarket and sign in only at `/admin-admin/login`.
  - `marketmaster` — Market portal (`/market/*`): POS, sales, payments, products, categories, barcodes — scoped to their assigned supermarket.
  - `manager` — Manager portal (`/manager/*`): inventory, stock, products, POS, reports — scoped to their assigned supermarket.
  - `viewer` — read-only exploration of Dashboard, Products, and Categories. Viewer accounts cannot sign in.
- **Notifications (header bell + sidebar, portal pages only):** persisted per-user alerts — low/out-of-stock crossings (after sales, adjustments, and stock issues), pending payments (including an end-of-day escalation for payments still pending since yesterday), sale cancellations and stock write-offs (to the store's manager), product/stock additions by any user — manager, marketmaster or admin (to the store's managers), receipt-ready notices when a payment is confirmed by someone else, and admin-only alerts for supermarket/account administration, settings changes, and repeated failed or wrong-page sign-ins. Store managers/marketmasters are also alerted when a product is deactivated or deleted, when a category is created, renamed, moved, or deleted, when a sale discount reaches 20% and at least TZS 5,000 (to managers), when their store's subscription window is changed by an administrator, when their account signs in from a new device, and when a settings change is scoped to their store. Administrators are alerted once when a store's subscription actually ends; managers/marketmasters receive a consolidated daily low-stock summary each morning (via the daily cron, with the sign-in sweep as fallback), and administrators receive a weekly cross-store summary on Mondays. Notifications are always scoped to the recipient's own supermarket (admins receive platform-wide alerts). Your own actions confirm with a transient toast only — no bell row. Disabling an account or changing its role ends that user's session with an explanation on the sign-in page. Each notification can be deleted individually (trash button) or all at once (Clear all), and notifications automatically expire from the inbox after 72 hours. Sign-in is rate-limited per IP (30 failed attempts per 10 minutes → HTTP 429), and an account locks after 10 failed attempts until an administrator unblocks it from the Users page (admins can also block an account manually there). The bell and Cart/POS shortcuts appear in the header only on portal pages (`/admin/*`, `/manager/*`, `/market/*`); the sidebar Notifications button opens the same bottom-sheet panel everywhere. Admins can send a test bell notification to all active accounts from `/admin/notification` when `NOTIFICATION_TEST_ENABLED=true`. When `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` are set (generate with `node scripts/generate-vapid-keys.mjs`), signed-in devices are instantly asked via a bottom-sheet prompt to allow browser notifications (tapping **Not now** re-asks after 12 hours, and blocked devices get a recovery sheet until allowed), and every bell notification is also delivered as an instant Web Push to subscribed devices. On iPhone, Web Push only works after adding the site to the Home Screen (iOS limitation) — Safari tabs get install guidance instead of a permission prompt. Browsers without Web Push support (in-app webviews, very old Safari) get an explanation sheet instead of failing silently; the inbox and in-app toasts work everywhere. Managers also receive an automatic previous-day sales digest (sale count, confirmed revenue, top seller, low-stock count) in their inbox and via Web Push on subscribed devices — delivered by a daily 00:05 East Africa Time cron (with the sign-in/notification-open sweep as fallback), never via WhatsApp.

- **Manager store settings (`/manager/setting`):** a manager sees their own store's account here — store name read-only (admin-only to change), editable phone number, location, and store image, with every change audit-logged and notified to administrators (`STORE_DETAILS_UPDATED` / `STORE_IMAGE_UPDATED` / `STORE_IMAGE_REMOVED`); the Store Subscription window (status, start, end, and end of bonus); the store's manager and marketmaster accounts (read-only); and the store gateway card (QR, copyable `/login/<id>` link, WhatsApp share) for their store. The plural `/manager/settings` URL works as an alias.
- **24/7 Support (sidebar + public-page floating button):** signed-in managers and marketmasters get a “24/7 Support” entry in the sidebar on portal pages, and a floating WhatsApp button appears only on the public entry pages — the store chooser (`/`) and a store's sign-in page (`/login/<id>`) — opening chat/call options for Marketplace platform help on WhatsApp at +255 711 252 758 (`lib/support.ts`). The floating button does not appear on any signed-in portal page.
- **Download App (sidebar):** every signed-in user gets a Download App entry in the sidebar. Tapping it opens a bottom sheet: on Android/desktop Chrome/Edge a **Download App** button fires the browser's native PWA install prompt (manual menu steps shown when one-tap install isn't available); on iPhone the sheet shows the Safari Share → Add to Home Screen guide; already-installed devices see a confirmation. When running as the installed app on Android/iOS at phone widths, a glassy bottom nav bar (Home, POS, Products, Profile with the user's photo) provides quick navigation. Installing from a supermarket gateway link (`/login/<id>`) uses that link's manifest (`id` and `start_url` scoped to the gateway, always under the system Marketplace name and logo), so the installed app opens straight on its onboarding/login instead of the root picker. The root `/` is always the store chooser (guests pick a store; it never auto-jumps to a `/login/<id>` page), and it carries Marketplace Open Graph/Twitter tags with the app icon. iOS in-app browsers (WhatsApp, Instagram, Chrome on iOS) automatically show guidance to open the link in Safari so the home-screen app runs without browser buttons.
- **Installed-app onboarding (`/login/<id>`):** in standalone app mode (Android, iOS, or desktop PWA) the first visit to a supermarket's sign-in link shows a glassy premium four-slide tutorial contextualized to that supermarket — Marketplace app icon intro, animated POS scan-to-receipt walkthrough, animated add-product/stock/barcode walkthrough, then the supermarket's photo, name, location, and phone with Get Started into its login form. Skip or finishing remembers completion per supermarket.
- **Supermarket subscriptions:** admins set a start date, end date, and optional bonus days per supermarket at `/admin/supermarket/<id>`; managers/marketmasters cannot sign in until a subscription window is set and can sign in only while it (including bonus days) is active, are notified 3 days and 24 hours before access ends, and see a subscription-ended message at login afterwards until the admin sets a new window. While signed in, managers/marketmasters are re-checked in the background every 12 hours (and on app resume) and are signed out as soon as the subscription lapses.

- **Online-only POS checkout:** every sale is confirmed by the server before a receipt is issued. If the device cannot reach the server, checkout shows an error and preserves the cart/scans for retry — sales are never queued or faked locally.

## Pages

- `/` — Supermarket picker for guests (each links to its own `/login/[id]`); signed-in staff land on their portal home
- `/login/[id]` — Per-store sign-in for its assigned managers and marketmasters only; each URL carries its own Open Graph tags (store photo, name, location, and phone) for link previews
- `/admin-admin/login` — Administrator sign-in (admin accounts only)
- `/dashboard` (portal dashboards at `/admin`, `/manager`, `/market`) — Analytics dashboard in the `Africa/Dar_es_Salaam` timezone, per-supermarket for admins
- `/admin/management` — Enter any supermarket to manage its products, categories, and stock (`/admin/management/:id/product`, `/admin/management/:id/category`); each store page also shows its gateway card (photo, Scan Here QR to `/login/:id`), the copyable sign-in link, and a Share on WhatsApp button that sends the store's login link (the gateway image downloads separately)
- `/pos` — Unified Point of Sale (barcode scanning + idempotent atomic checkout)
- `/shopping-cart` — Dedicated basket review
- `/sales` & `/sales/[id]` — Order directory, line items, and Cancel & Restock
- `/receipt` & `/receipt/[id]` — Thermal receipt (`58mm`/`80mm`), PNG download, and WhatsApp share
- `/payments` — Payment reconciliation & approval workflow
- `/products` & `/products/[id]` — Product catalogue, editing, margin analytics, and Code 128 pack/carton barcodes
- `/categories` — Category management (each store's own categories only)
- `/stock` & `/stock/movements` — Visual item camera counter, barcode `IN`/`OUT`, Damaged/Lost/Count adjustments, and a filterable movement ledger with a premium Marketplace-branded PDF export (store photo/contact, IN/OUT, cost, profit, discount and current stock)
- `/barcodes` — Bulk Code 128 shelf & sticker print studio
- `/reports` — End-of-Day Z-Report & Gross Profit Analytics
- `/users` — Admin user & RBAC management
- `/profile` — User profile & password management
- `/settings` — Store & POS settings + system diagnostics

## Documentation (`docs/`)

- `docs/architecture.md` — System architecture
- `docs/development-plan.md` — Execution tracker & verification log
- `docs/database-schema.md` — PostgreSQL / Prisma data model
- `docs/inventory-workflow.md` — Stock adjustments, counts, and movement workflow
- `docs/pos-integration.md` — Atomic idempotent POS checkout
- `docs/api-documentation.md` — REST endpoint reference
- `docs/testing.md` — Automated Vitest suites & verification checklist
- `docs/deployment.md` — Backup, migration, production build & rollback guide

## Verification Commands

```bash
npx prisma validate
npm run typecheck
npm run lint
npm test
npm run build
```
