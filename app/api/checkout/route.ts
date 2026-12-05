// POST /api/checkout - Create a POS sale, deduct stock, record payment & receipt.
//
// Always re-prices items from PostgreSQL so client totals can never tamper
// with charges. Supports walk-in cash customers (email is optional) as well as
// linked Customer accounts (awarding loyalty points automatically).

import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { badRequest, json, serverError } from "@/lib/http";
import { prisma } from "@/lib/db";
import { requirePos } from "@/lib/auth/request";
import { generateReceipt } from "@/lib/receipt";
import { sendOrderEmail } from "@/lib/mail";
import { isEmailValid, text as cleanText } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";
import { publishInventoryEvent } from "@/lib/realtime/event-bus";
import {
  isMissingTwinTables,
  syncTwinDeductionInTx,
} from "@/services/digital-twin.service";
import { ensureDigitalTwinSchema } from "@/lib/digital-twin/ensure-schema";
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

export async function POST(request: NextRequest) {
  const guard = await requirePos(request);
  if (!guard.ok) return guard.response;

  try {
    await ensureDigitalTwinSchema().catch(() => undefined);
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
          const taxAmount = Number(existingSale.tax);
          const grandTotal = Number(existingSale.finalAmount);
          const existingTaxRate =
            subtotal - discount > 0
              ? Number(((taxAmount / (subtotal - discount)) * 100).toFixed(2))
              : 0;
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
            taxAmount,
            taxRatePercent: existingTaxRate,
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
              taxAmount,
              grandTotal,
              paymentStatus: existingSale.payment.status,
              controlNumber: existingSale.payment.controlNumber,
              createdAt: existingSale.createdAt,
            },
            receipt: replayReceipt,
          });
        }
      } catch (err) {
        if (!isMissingTwinTables(err)) throw err;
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

    const rawTaxRate =
      body.taxRatePercent !== undefined ? Number(body.taxRatePercent) : 15;
    if (!Number.isFinite(rawTaxRate) || rawTaxRate < 0 || rawTaxRate > 50) {
      return badRequest("taxRatePercent must be between 0 and 50.");
    }
    const taxRateDecimal = new Prisma.Decimal(rawTaxRate).div(100);

    const rawDiscount =
      body.discount !== undefined && body.discount !== ""
        ? Number(body.discount)
        : 0;
    if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
      return badRequest("Discount must be 0 or greater.");
    }
    const requestedDiscount = new Prisma.Decimal(rawDiscount.toFixed(2));

    let customerId: bigint | null = null;
    if (body.customerId && /^\d+$/.test(String(body.customerId))) {
      customerId = BigInt(String(body.customerId));
    }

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
        select: { id: true, name: true, quantity: true, price: true },
      });

      for (const [pidStr, qty] of requestedQuantities.entries()) {
        const product = products.find((p) => p.id === BigInt(pidStr));
        if (!product) {
          throw new CheckoutError(`Product not found: ${pidStr}`, 404);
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

      // Deduct stock atomically per product AND synchronize 3D Digital Twin
      // shelf positions / warehouse reserve inside the same DB transaction.
      const touchedShelfIds: string[] = [];
      const touchedPositionIds: string[] = [];
      const positionUpdates: Array<{
        productId: string;
        shelfCode?: string;
        positionId?: string;
        quantity: number;
      }> = [];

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

        const synced = await syncTwinDeductionInTx(tx, pid, qty);
        touchedShelfIds.push(...synced.touchedShelfIds);
        touchedPositionIds.push(...synced.touchedPositionIds);
        if (synced.positionUpdates.length > 0) {
          positionUpdates.push(...synced.positionUpdates);
        } else {
          positionUpdates.push({
            productId: pidStr,
            quantity: Math.max(0, product.quantity - qty),
          });
        }
      }

      const totalAmount = lines.reduce(
        (sum, l) => sum.plus(l.total),
        new Prisma.Decimal(0),
      );
      const effectiveDiscount = requestedDiscount.gt(totalAmount)
        ? totalAmount
        : requestedDiscount;
      const taxableSubtotal = totalAmount.minus(effectiveDiscount);
      const taxAmount = taxableSubtotal.times(taxRateDecimal);
      const finalAmount = taxableSubtotal.plus(taxAmount);

      // Verify optional customer FK if passed.
      let validCustomerId: bigint | null = null;
      if (customerId !== null) {
        const customerRow = await tx.customer.findUnique({
          where: { id: customerId },
          select: { id: true },
        });
        if (customerRow) {
          validCustomerId = customerRow.id;
        }
      }

      const createdSale = await tx.sale.create({
        data: {
          customerId: validCustomerId,
          userId: guard.user.id,
          idempotencyKey,
          totalAmount,
          tax: taxAmount,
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

      // Award loyalty points (1 pt per 1,000 TZS) for linked customer accounts.
      if (validCustomerId !== null) {
        const earnedPoints = Math.floor(Number(finalAmount) / 1000);
        if (earnedPoints > 0) {
          await tx.customer.update({
            where: { id: validCustomerId },
            data: { loyaltyPoints: { increment: earnedPoints } },
          });
        }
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
        touchedShelfIds,
        touchedPositionIds,
        positionUpdates,
      };
    });

    // Post-commit audit log & real-time 3D Digital Twin SSE broadcast (Phases 9, 12, 16).
    const totalSoldUnits = sale.lines.reduce((sum, l) => sum + l.quantity, 0);
    await recordAuditLog({
      actorId: guard.user.id,
      action: "POS_SALE_COMPLETED",
      entityType: "SALE",
      entityId: sale.id.toString(),
      summary: `POS sale #${sale.id.toString()} completed (${totalSoldUnits} unit(s), ${sale.paymentMethod}).`,
      metadata: {
        touchedShelfIds: sale.touchedShelfIds,
        touchedPositionIds: sale.touchedPositionIds,
      },
    });

    const primaryUpdate = sale.positionUpdates[0];
    publishInventoryEvent({
      type: "sale_completed",
      shelfId: sale.touchedShelfIds[0],
      shelfCode: primaryUpdate?.shelfCode,
      positionId: primaryUpdate?.positionId ?? sale.touchedPositionIds[0],
      productId: primaryUpdate?.productId ?? sale.lines[0]?.productId.toString(),
      quantity: primaryUpdate?.quantity,
      delta: -totalSoldUnits,
      updates: sale.positionUpdates,
      summary: `POS sale #${sale.id.toString()}: -${totalSoldUnits} unit(s)`,
    });

    const subtotal = Number(sale.totalAmount);
    const discount = Number(sale.discount);
    const taxAmount = Number(sale.tax);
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
      taxAmount,
      taxRatePercent: rawTaxRate,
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
        taxAmount,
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
