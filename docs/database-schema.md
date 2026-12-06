# PostgreSQL Database Architecture

All tables live in the existing Neon PostgreSQL `public` schema using the `supermarketzanzibar_*` prefix. Migrations under `prisma/migrations/` are **strictly additive** (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`) so production data is never deleted, reset, or truncated.

## Core Existing Tables (Preserved)
- `supermarketzanzibar_customuser` (`User`)
- `supermarketzanzibar_category` (`Category`)
- `supermarketzanzibar_supplier` (`Supplier`)
- `supermarketzanzibar_customer` (`Customer`)
- `supermarketzanzibar_product` (`Product`) — extended with nullable `sku`, `brand`, `unit_of_measure`, `supermarket_id`
- `supermarketzanzibar_productbarcode` (`ProductBarcode`)
- `supermarketzanzibar_sale` (`Sale`) — extended with nullable `idempotency_key` (unique partial index preventing duplicate checkouts)
- `supermarketzanzibar_saleitem` (`SaleItem`)
- `supermarketzanzibar_stockmovement` (`StockMovement`) — extended with nullable `source_location_id`, `destination_location_id`, `performed_by_id`, `reference`, `notes`
- `supermarketzanzibar_payment` (`Payment`)
- `refresh_token` (`RefreshToken`)

| Prisma Model | Physical Table | Purpose |
| :--- | :--- | :--- |
| `PurchaseOrder` & `PurchaseOrderItem` | `supermarketzanzibar_purchaseorder*` | Supplier replenishment orders with `Decimal(12,2)` financials |
| `GoodsReceipt` | `supermarketzanzibar_goodsreceipt` | Receiving records updating stock & PO received quantities |
| `AuditLog` | `supermarketzanzibar_auditlog` | Immutable actor/entity audit trail for transfers, POs, adjustments, and cancellations |

## Applying the Migration
```bash
npx prisma migrate deploy
npx prisma generate
```
