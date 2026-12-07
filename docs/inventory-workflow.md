

## 1. Real Stock Integrity Guarantees

- **No negative stock**: All stock deductions use conditional atomic updates (`quantity: { gte: units }`) inside Prisma `$transaction` blocks.
- **Full audit trail**: Every adjustment, stock movement, and POS checkout writes a `StockMovement` row and an `AuditLog` entry with the acting user's ID.


```text
Stock IN (staff-recorded via /stock/movements or /stock/adjustments)
         ├─ Increments Product.quantity
         ├─ Records StockMovement (IN/COUNT/ADJUSTMENT_IN) & AuditLog
         -> POS Sale (/pos)
            ├─ Idempotent checkout check (idempotencyKey)
            ├─ Conditional decrement of Product.quantity
            ├─ Records StockMovement (OUT) & AuditLog
```



| Operation | Behavior |
|---|---|
| `COUNT` | Reconciles physical count against PostgreSQL, computing exact delta (`COUNT` movement). |
| `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` | Controlled manual stock correction with mandatory audit reason. |

## 4. Visual Camera Counter & Barcode Terminal

All pre-existing `/stock` workflows remain preserved:
- Barcode-free visual item camera counting (`VisualItemCameraCounter`) to register new products with auto-generated Code 128 barcodes.
