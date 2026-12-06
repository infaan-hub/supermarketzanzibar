

## 1. Atomic Checkout Pipeline (`POST /api/checkout`)

1. **RBAC Guard**: Only `admin`, `manager`, and `cashier` roles (`requirePos`) can complete POS sales.
2. **Idempotency Protection (Phase 17)**:
   - `hooks/usePosCart.ts` attaches a unique `idempotencyKey` (`pos-<uuid>`) per checkout attempt.
   - Before mutating stock, `POST /api/checkout` checks `Sale.idempotencyKey`. If already processed, it replays the stored receipt (`idempotentReplay: true`) without double-charging or deducting stock twice.
3. **Authoritative Server Pricing**: Line prices and discounts are calculated from PostgreSQL `Product.price` using `Prisma.Decimal`. Client-supplied totals are ignored.
   - Inside a single `prisma.$transaction`:
     - Conditional `product.updateMany({ where: { id, isActive: true, quantity: { gte: qty } }, data: { quantity: { decrement: qty } } })` prevents overselling under concurrent cashier traffic.
     - Records `Sale`, `SaleItem[]`, `Payment`, `Customer.loyaltyPoints` (if linked), and `StockMovement` (`OUT`, `performedById`, `reference: SALE-<id>`).
5. **Post-Commit Broadcast**:

## 2. Sale Cancellation & Restock (`PATCH /api/sales/[id]`)

When a Manager or Administrator cancels a non-cancelled sale:
- `Product.quantity` is incremented back atomically.


When a sale completes on `/pos`:
