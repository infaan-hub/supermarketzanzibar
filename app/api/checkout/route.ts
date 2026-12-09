// POST /api/checkout - Create a POS sale, deduct stock, record payment & receipt.
//
// Always re-prices items from PostgreSQL so client totals can never tamper
// with charges. Walk-in customer name/contact details are free-text
// snapshot fields on the sale (used on receipts).

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { badRequest, json, serverError } from "@/lib/http";
import { prisma } from "@/lib/db";
import { requirePos } from "@/lib/auth/request";
import {
  canAccessProduct,
  isStoreStaffRole,
} from "@/lib/supermarket-access";
import { generateReceipt } from "@/lib/receipt";
import { sendOrderEmail } from "@/lib/mail";
import { isEmailValid, text as cleanText } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";
import {
  createNotification,
  isLargeDiscount,
  notifyStockLevelCrossing,
  notifySupermarketUsers,
} from "@/lib/notifications";

import {
  BarcodeSaleError,
  markSaleBarcodesSold,
  markScannedBarcodesSold,
  resolveScannedBarcodes,
  type ResolvedScannedBarcode,
} from "@/services/barcode-sale.service";

const VALID_METHODS = new Set(["cash", "mobile_money", "card", "bank_transfer"]);

interface CheckoutItem {
  productId: string;
  quantity: number;
  price?: number;
}

class CheckoutError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = "CheckoutError";
  }
}

async function handlePOST(request: NextRequest) {
  const guard = await requirePos(request);
  if (!guard.ok) return guard.response;

  try {
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== "object") {
      return badRequest("A JSON body is required.");
    }

    const rawIdempotencyKey =
      typeof body.idempotencyKey === "string"
        ? body.idempotencyKey.trim().slice(0, 80)
        : request.headers.get("x-idempotency-key")?.trim().slice(0, 80) || "";
    const idempotencyKey = rawIdempotencyKey || null;

    // Phase 17: Idempotent replay check prevents double-charging or duplicate stock deductions.
    if (idempotencyKey) {
      try {
        const existingSale = await prisma.sale.findUnique({
          where: { idempotencyKey },
          include: {
            items: { include: { product: { select: { name: true } } } },
            payment: true,
          },
        });
        if (existingSale && existingSale.payment) {
          const subtotal = Number(existingSale.totalAmount);
          const discount = Number(existingSale.discount);
          const grandTotal = Number(existingSale.finalAmount);
          const replayReceipt = generateReceipt({
            saleId: existingSale.id.toString(),
            controlNumber: existingSale.payment.controlNumber,
            customerFullName: existingSale.customerFullName,
            customerEmail: existingSale.customerEmail,
            items: existingSale.items.map((i) => ({
              productId: i.productId.toString(),
              productName: i.product.name,
              price: Number(i.price),
              quantity: i.quantity,
              lineTotal: Number(i.total),
            })),
            subtotal,
            discount,
            grandTotal,
            paymentMethod: existingSale.paymentMethod,
            paymentStatus: existingSale.payment.status,
            createdAt: existingSale.createdAt,
          });
          return json({
            idempotentReplay: true,
            sale: {
              id: existingSale.id.toString(),
              customerFullName: existingSale.customerFullName,
              customerEmail: existingSale.customerEmail,
              paymentMethod: existingSale.paymentMethod,
              status: existingSale.status,
              subtotal,
              discount,
              grandTotal,
              paymentStatus: existingSale.payment.status,
              controlNumber: existingSale.payment.controlNumber,
              createdAt: existingSale.createdAt,
            },
            receipt: replayReceipt,
          });
        }
      } catch {
        // Idempotency lookup failure must not block a fresh checkout.
      }
    }

    const items = (body.items ?? []) as CheckoutItem[];
    const barcodes = (Array.isArray(body.barcodes) ? body.barcodes : [])
      .map((value) => (typeof value === "string" ? value.trim() : ""))
      .filter(Boolean)
      .slice(0, 500);

    if (barcodes.length === 0 && (!Array.isArray(items) || items.length === 0)) {
      return badRequest("At least one item or scanned barcode is required.");
    }

    const customerEmail = cleanText(body.customerEmail) ?? "";
    if (customerEmail && !isEmailValid(customerEmail)) {
      return badRequest("Enter a valid customer email address or leave it blank.");
    }

    const customerFullName = cleanText(body.customerFullName) ?? "Walk-in Customer";
    const customerPhone = cleanText(body.customerPhone) ?? "";
    const customerAddress = cleanText(body.customerAddress) ?? "";
    const rawMethod =
      typeof body.paymentMethod === "string"
        ? body.paymentMethod.trim().toLowerCase()
        : "cash";
    const paymentMethod = VALID_METHODS.has(rawMethod) ? rawMethod : "cash";

    const rawDiscount =
      body.discount !== undefined && body.discount !== ""
        ? Number(body.discount)
        : 0;
    if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
      return badRequest("Discount must be 0 or greater.");
    }
    const requestedDiscount = new Prisma.Decimal(rawDiscount.toFixed(2));

    const sale = await prisma.$transaction(async (tx) => {
      const requestedQuantities = new Map<string, number>();
      const lines: Array<{
        productId: bigint;
        productName: string;
        quantity: number;
        price: Prisma.Decimal;
        total: Prisma.Decimal;
      }> = [];
      let scannedLines: ResolvedScannedBarcode[] = [];

      if (barcodes.length > 0) {
        scannedLines = await resolveScannedBarcodes(tx, barcodes);
        for (const scan of scannedLines) {
          if (!scan.isActive) {
            throw new CheckoutError(
              `Product "${scan.productName}" is not active.`,
              404,
            );
          }
          if (
            !Number.isInteger(scan.quantityMultiplier) ||
            scan.quantityMultiplier <= 0
          ) {
            throw new CheckoutError(
              `Barcode ${scan.barcode} uses a fractional pack size that POS cannot sell.`,
              400,
            );
          }
          const pid = scan.productId.toString();
          requestedQuantities.set(
            pid,
            (requestedQuantities.get(pid) ?? 0) + scan.quantityMultiplier,
          );
          lines.push({
            productId: scan.productId,
            productName: scan.productName,
            quantity: scan.quantityMultiplier,
            price: scan.unitPrice,
            total: scan.unitPrice.times(scan.quantityMultiplier),
          });
        }
      } else {
        for (const item of items) {
          if (!item?.productId || !/^\d+$/.test(String(item.productId))) {
            throw new CheckoutError("Invalid product ID in cart.", 400);
          }
          const quantity = Number(item.quantity);
          if (!Number.isInteger(quantity) || quantity <= 0) {
            throw new CheckoutError(
              `Invalid quantity for product ${item.productId}.`,
              400,
            );
          }
          const pid = String(item.productId);
          requestedQuantities.set(
            pid,
            (requestedQuantities.get(pid) ?? 0) + quantity,
          );
        }
      }

      const uniqueIds = Array.from(requestedQuantities.keys()).map((id) =>
        BigInt(id),
      );
      const products = await tx.product.findMany({
        where: { id: { in: uniqueIds }, isActive: true },
        select: {
          id: true,
          name: true,
          quantity: true,
          price: true,
          supermarketId: true,
        },
      });

      for (const [pidStr, qty] of requestedQuantities.entries()) {
        const product = products.find((p) => p.id === BigInt(pidStr));
        if (!product) {
          throw new CheckoutError(`Product not found: ${pidStr}`, 404);
        }
        // Isolation: store staff can only sell their own supermarket's
        // products (covers both barcode scans and cart items).
        if (
          isStoreStaffRole(guard.user.role) &&
          !canAccessProduct(guard.user, product.supermarketId)
        ) {
          throw new CheckoutError(
            `"${product.name}" belongs to another supermarket and cannot be sold here.`,
            403,
          );
        }
        if (product.quantity < qty) {
          throw new CheckoutError(
            `Insufficient stock for "${product.name}". Available: ${product.quantity}, requested: ${qty}.`,
            409,
          );
        }
      }

      if (barcodes.length === 0) {
        for (const item of items) {
          const pid = BigInt(item.productId);
          const product = products.find((p) => p.id === pid)!;
          const quantity = Number(item.quantity);
          const price = new Prisma.Decimal(product.price);
          lines.push({
            productId: product.id,
            productName: product.name,
            quantity,
            price,
            total: price.times(quantity),
          });
        }
      }

      // Deduct stock atomically per product inside the same DB transaction.
      for (const [pidStr, qty] of requestedQuantities.entries()) {
        const pid = BigInt(pidStr);
        const product = products.find((p) => p.id === pid)!;
        const updated = await tx.product.updateMany({
          where: { id: pid, isActive: true, quantity: { gte: qty } },
          data: { quantity: { decrement: qty } },
        });
        if (updated.count === 0) {
          throw new CheckoutError(
            `Insufficient stock for "${product.name}". Please rescan the item.`,
            409,
          );
        }
      }

      const totalAmount = lines.reduce(
        (sum, l) => sum.plus(l.total),
        new Prisma.Decimal(0),
      );
      const effectiveDiscount = requestedDiscount.gt(totalAmount)
        ? totalAmount
        : requestedDiscount;
      const finalAmount = totalAmount.minus(effectiveDiscount);

      const createdSale = await tx.sale.create({
        data: {
          userId: guard.user.id,
          idempotencyKey,
          totalAmount,
          discount: effectiveDiscount,
          finalAmount,
          paymentMethod,
          paymentConfirmed: true,
          termsAccepted: true,
          customerFullName,
          customerEmail,
          customerPhone,
          customerAddress,
          status: "completed",
          date: new Date(),
          items: {
            create: lines.map((l) => ({
              productId: l.productId,
              quantity: l.quantity,
              price: l.price,
              total: l.total,
            })),
          },
        },
        include: { items: true },
      });

      // Record stock OUT movements linked to each SaleItem.
      for (const itemRow of createdSale.items) {
        await tx.stockMovement.create({
          data: {
            productId: itemRow.productId,
            saleItemId: itemRow.id,
            quantity: itemRow.quantity,
            movementType: "OUT",
            performedById: guard.user.id,
            reference: `SALE-${createdSale.id.toString()}`,
            notes: `POS checkout (${paymentMethod})`,
          },
        });
      }

      // Mark the exact scanned labels sold, or consume unsold unit labels FIFO
      // for product-quantity carts. This keeps the barcode viewer in sync.
      if (scannedLines.length > 0) {
        await markScannedBarcodesSold(tx, createdSale.id, scannedLines);
      } else {
        await markSaleBarcodesSold(
          tx,
          createdSale.id,
          new Map(
            Array.from(requestedQuantities.entries()).map(([id, qty]) => [
              BigInt(id),
              qty,
            ]),
          ),
        );
      }

      const now = new Date();
      const controlNumber = `ZN${now.getFullYear().toString().slice(2)}${String(
        now.getMonth() + 1,
      ).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}${Math.floor(
        Math.random() * 100000000,
      )
        .toString()
        .padStart(8, "0")}`;

      const payment = await tx.payment.create({
        data: {
          saleId: createdSale.id,
          controlNumber,
          paymentMethod,
          status: "confirmed",
          confirmedById: guard.user.id,
        },
      });

      return {
        ...createdSale,
        payment,
        lines,
        scannedCount: scannedLines.length,
        stockChanges: products.map((product) => ({
          productId: product.id,
          productName: product.name,
          supermarketId: product.supermarketId,
          previousQuantity: product.quantity,
          newQuantity:
            product.quantity - (requestedQuantities.get(product.id.toString()) ?? 0),
        })),
      };
    });

    // Post-commit audit log.
    const totalSoldUnits = sale.lines.reduce((sum, l) => sum + l.quantity, 0);
    await recordAuditLog({
      actorId: guard.user.id,
      action: "POS_SALE_COMPLETED",
      entityType: "SALE",
      entityId: sale.id.toString(),
      summary: `POS sale #${sale.id.toString()} completed (${totalSoldUnits} unit(s), ${sale.paymentMethod}).`,
    });

    // Notifications (best-effort): low/out-of-stock crossings for the
    // selling supermarket's staff, and pending-payment alerts if this sale
    // is awaiting confirmation.
    for (const change of sale.stockChanges) {
      await notifyStockLevelCrossing({
        productId: change.productId,
        productName: change.productName,
        supermarketId: change.supermarketId,
        previousQuantity: change.previousQuantity,
        newQuantity: change.newQuantity,
        excludeUserId: guard.user.id,
      });
    }
    // Large-discount alert: a discount of at least 20% (and TZS 5,000+)
    // goes to the store's managers in real time (best-effort).
    const saleSubtotal = Number(sale.totalAmount);
    const saleDiscount = Number(sale.discount);
    if (
      isLargeDiscount(saleSubtotal, saleDiscount) &&
      saleDiscount >= 5000
    ) {
      const saleSupermarketId =
        guard.user.supermarketId ?? sale.stockChanges[0]?.supermarketId ?? null;
      const pct = Math.round((saleDiscount / saleSubtotal) * 100);
      await notifySupermarketUsers(saleSupermarketId, ["manager"], {
        type: "LARGE_DISCOUNT",
        severity: "warning",
        title: "Large discount given",
        body: `Sale #${sale.id.toString()} gave a ${pct}% discount (TZS ${saleDiscount.toLocaleString()} off TZS ${saleSubtotal.toLocaleString()}) by ${guard.user.fullName || guard.user.username}.`,
        linkPath: `/sales/${sale.id.toString()}`,
        entityType: "SALE",
        entityId: sale.id.toString(),
        dedupeKeyBase: `LARGE_DISCOUNT:${sale.id.toString()}`,
        excludeUserId: guard.user.id,
      }).catch(() => undefined);
    }

    if (sale.payment.status === "pending") {
      const saleSupermarketId =
        guard.user.supermarketId ?? sale.stockChanges[0]?.supermarketId ?? null;
      await notifySupermarketUsers(saleSupermarketId, ["manager"], {
        type: "PAYMENT_PENDING",
        severity: "warning",
        title: "Payment pending confirmation",
        body: `Sale #${sale.id.toString()} (${sale.payment.controlNumber}) is awaiting payment confirmation.`,
        linkPath: "/payments",
        entityType: "SALE",
        entityId: sale.id.toString(),
        dedupeKeyBase: `PAYMENT_PENDING:${sale.id.toString()}`,
      });
      await createNotification({
        recipientId: guard.user.id,
        supermarketId: saleSupermarketId,
        type: "PAYMENT_PENDING",
        severity: "warning",
        title: "Payment pending confirmation",
        body: `Sale #${sale.id.toString()} (${sale.payment.controlNumber}) is awaiting payment confirmation.`,
        linkPath: "/payments",
        entityType: "SALE",
        entityId: sale.id.toString(),
        dedupeKey: `PAYMENT_PENDING:${sale.id.toString()}:${guard.user.id.toString()}`,
      });
    }

    const subtotal = Number(sale.totalAmount);
    const discount = Number(sale.discount);
    const grandTotal = Number(sale.finalAmount);

    const receipt = generateReceipt({
      saleId: sale.id.toString(),
      controlNumber: sale.payment.controlNumber,
      customerFullName,
      customerEmail,
      items: sale.lines.map((line) => ({
        productId: line.productId.toString(),
        productName: line.productName,
        price: Number(line.price),
        quantity: line.quantity,
        lineTotal: Number(line.total),
      })),
      subtotal,
      discount,
      grandTotal,
      paymentMethod: sale.paymentMethod,
      paymentStatus: sale.payment.status,
      createdAt: sale.createdAt,
    });

    if (customerEmail) {
      await sendOrderEmail(
        customerEmail,
        `Receipt #${sale.id.toString()} — Supermarket Zanzibar`,
        receipt,
      );
    }

    return json({
      sale: {
        id: sale.id.toString(),
        customerFullName,
        customerEmail,
        paymentMethod: sale.paymentMethod,
        status: sale.status,
        subtotal,
        discount,
        grandTotal,
        paymentStatus: sale.payment.status,
        controlNumber: sale.payment.controlNumber,
        createdAt: sale.createdAt,
      },
      receipt,
    });
  } catch (error) {
    if (error instanceof CheckoutError) {
      return json({ detail: error.message }, { status: error.status });
    }
    if (error instanceof BarcodeSaleError) {
      const status =
        error.code === "sold"
          ? 409
          : error.code === "not_found" || error.code === "inactive"
            ? 404
            : 400;
      return json({ detail: error.message }, { status });
    }
    console.error("Checkout failed:", error);
    return serverError(
      error instanceof Error ? error.message : "An unexpected error occurred.",
    );
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const POST = withRls(handlePOST);
