# PostgreSQL Database Architecture

All tables live in the existing Neon PostgreSQL `public` schema using the `supermarketzanzibar_*` prefix. Migrations under `prisma/migrations/` are idempotent (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`); the retired-feature cleanups (customer, supplier/procurement) are the exception — guarded `DROP ... IF EXISTS` statements that remove only the retired objects.

## Core Existing Tables (Preserved)
- `supermarketzanzibar_customuser` (`User`)
- `supermarketzanzibar_category` (`Category`)
- `supermarketzanzibar_product` (`Product`) — extended with nullable `sku`, `brand`, `unit_of_measure`, `supermarket_id`
- `supermarketzanzibar_productbarcode` (`ProductBarcode`)
- `supermarketzanzibar_sale` (`Sale`) — extended with nullable `idempotency_key` (unique partial index preventing duplicate checkouts)
- `supermarketzanzibar_saleitem` (`SaleItem`)
- `supermarketzanzibar_stockmovement` (`StockMovement`) — extended with nullable `source_location_id`, `destination_location_id`, `performed_by_id`, `reference`, `notes`
- `supermarketzanzibar_payment` (`Payment`)
- `refresh_token` (`RefreshToken`)

| Prisma Model | Physical Table | Purpose |
| :--- | :--- | :--- |
| `AuditLog` | `supermarketzanzibar_auditlog` | Immutable actor/entity audit trail for adjustments, stock movements, and cancellations |

## Applying the Migration
```bash
npx prisma migrate deploy
npx prisma generate
```
