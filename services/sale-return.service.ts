// Sale return/refund helpers.
//
// A return starts from the receipt control number, shows the whole sale,
// then restocks one line item at a time. Each restock is stamped with a
// per-item reference so the same line can never be returned twice, and the
// sale/payment are only closed once every line is back in stock.

import { prisma } from "@/lib/db";
import { normalizeBarcode } from "@/lib/barcodes";
import { releaseSaleBarcodes } from "@/services/barcode-sale.service";

export const RETURN_REFERENCE_PREFIX = "RETURN-SALE-";

export type SaleReturnErrorCode =
  | "not_found"
  | "conflict"
  | "bad_request";

export class SaleReturnError extends Error {
  constructor(
    message: string,
    public code: SaleReturnErrorCode = "bad_request",
  ) {
    super(message);
    this.name = "SaleReturnError";
  }
}

/** Stable per-line reference that marks a sale item as returned to stock. */
export function returnReference(
  saleId: bigint,
  saleItemId: bigint,
): string {
  return `${RETURN_REFERENCE_PREFIX}${saleId.toString()}-ITEM-${saleItemId.toString()}`;
}

export interface SaleReturnItem {
  id: string;
  productId: string;
  productName: string;
  barcode: string | null;
  price: number;
  quantity: number;
  lineTotal: number;
  /** Unit labels sold in this sale for the product (scan any of them). */
  soldBarcodes: string[];
  /** True when this line was already put back in stock. */
  returned: boolean;
}

export interface SaleReturnDetail {
  id: string;
  status: string;
  paymentStatus: string | null;
  paymentMethod: string;
  controlNumber: string | null;
  customerFullName: string;
  customerPhone: string;
  customerEmail: string;
  customerAddress: string;
  subtotal: number;
  discount: number;
  grandTotal: number;
  createdAt: Date;
  updatedAt: Date;
  items: SaleReturnItem[];
  allReturned: boolean;
  isCancelled: boolean;
  /** True when at least one line can still be returned. */
  returnable: boolean;
}

/** Full return view of a sale: items, sold labels and per-line state. */
export async function loadSaleReturnDetail(
  saleId: bigint,
): Promise<SaleReturnDetail | null> {
  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    include: {
      items: {
        include: {
          product: { select: { id: true, name: true, barcode: true } },
        },
        orderBy: { id: "asc" },
      },
      payment: true,
    },
  });
  if (!sale) return null;

  const itemIds = sale.items.map((item) => item.id);
  const [labels, returnMovements] = await Promise.all([
    prisma.productBarcode.findMany({
      where: { saleId, isPrimary: false },
      select: { barcode: true, productId: true, quantityMultiplier: true },
      orderBy: [{ createdAt: "asc" }, { barcode: "asc" }],
    }),
    itemIds.length > 0
      ? prisma.stockMovement.findMany({
          where: {
            saleItemId: { in: itemIds },
            reference: { startsWith: `${RETURN_REFERENCE_PREFIX}${saleId.toString()}-ITEM-` },
          },
          select: { reference: true },
        })
      : Promise.resolve([]),
  ]);

  const returnedReferences = new Set(
    returnMovements.map((movement) => movement.reference),
  );

  // Distribute the sold stock labels across the sale's lines per product so
  // each line shows only its own labels (two lines of the same product no
  // longer repeat the same codes). Lines are walked in id order and consume
  // labels until their quantity is covered.
  const labelsByProduct = new Map<
    string,
    Array<{ barcode: string; units: number }>
  >();
  for (const label of labels) {
    const key = label.productId.toString();
    const pool = labelsByProduct.get(key) ?? [];
    pool.push({
      barcode: label.barcode,
      units: Math.max(1, Math.round(Number(label.quantityMultiplier)) || 1),
    });
    labelsByProduct.set(key, pool);
  }
  const consumedByProduct = new Map<string, number>();

  const items: SaleReturnItem[] = sale.items.map((item) => {
    const returned = returnedReferences.has(returnReference(saleId, item.id));
    const key = item.productId.toString();
    const pool = labelsByProduct.get(key) ?? [];
    let index = consumedByProduct.get(key) ?? 0;
    let remaining = item.quantity;
    const soldBarcodes: string[] = [];
    // Returned lines already released their labels; only pending lines may
    // consume the remaining pool, so a returned line can never swallow the
    // next product's label.
    if (!returned) {
      while (remaining > 0 && index < pool.length) {
        const label = pool[index];
        index += 1;
        soldBarcodes.push(label.barcode);
        remaining -= label.units;
      }
      consumedByProduct.set(key, index);
    }

    return {
      id: item.id.toString(),
      productId: item.productId.toString(),
      productName: item.product.name,
      barcode: item.product.barcode || null,
      price: Number(item.price),
      quantity: item.quantity,
      lineTotal: Number(item.total),
      soldBarcodes,
      returned,
    };
  });

  return {
    id: sale.id.toString(),
    status: sale.status,
    paymentStatus: sale.payment?.status ?? null,
    paymentMethod: sale.payment?.paymentMethod ?? sale.paymentMethod,
    controlNumber: sale.payment?.controlNumber ?? null,
    customerFullName: sale.customerFullName.trim() || "Walk-in Customer",
    customerPhone: sale.customerPhone || "",
    customerEmail: sale.customerEmail || "",
    customerAddress: sale.customerAddress || "",
    subtotal: Number(sale.totalAmount),
    discount: Number(sale.discount),
    grandTotal: Number(sale.finalAmount),
    createdAt: sale.createdAt,
    updatedAt: sale.updatedAt,
    items,
    allReturned: items.length > 0 && items.every((item) => item.returned),
    isCancelled: sale.status === "cancelled",
    returnable:
      sale.status !== "cancelled" && items.some((item) => !item.returned),
  };
}

/** Receipt lookup: resolve a control number to its sale's return view. */
export async function findSaleByControlNumber(
  rawControlNumber: string,
): Promise<SaleReturnDetail | null> {
  const controlNumber = rawControlNumber.trim();
  if (!controlNumber) return null;

  const payment =
    (await prisma.payment.findUnique({
      where: { controlNumber },
      select: { saleId: true },
    })) ??
    (await prisma.payment.findFirst({
      where: { controlNumber: { equals: controlNumber, mode: "insensitive" } },
      select: { saleId: true },
    }));

  if (!payment) return null;
  return loadSaleReturnDetail(payment.saleId);
}

export interface ReturnSaleItemInput {
  saleId: bigint;
  saleItemId: bigint;
  barcode: string;
  actorId: bigint;
}

export interface ReturnSaleItemResult {
  saleItemId: string;
  productId: string;
  productName: string;
  quantity: number;
  productQuantity: number;
  saleFullyReturned: boolean;
}

/**
 * Put one sale line back in stock.
 *
 * The scanned barcode must have belonged to this sale (the product's primary
 * code or a unit label sold on it). The sale stays open until every line has
 * been returned; then it is cancelled and its payment marked refunded, the
 * same terminal state as Cancel & Restock.
 */
export async function returnSaleItem(
  input: ReturnSaleItemInput,
): Promise<ReturnSaleItemResult> {
  const barcode = normalizeBarcode(input.barcode);
  if (!barcode) {
    throw new SaleReturnError("Scan the sold product barcode.", "bad_request");
  }

  return prisma.$transaction(async (tx) => {
    // Serialize concurrent returns of the same sale.
    await tx.$queryRaw<Array<{ id: bigint }>>`
      SELECT id FROM supermarketzanzibar_sale WHERE id = ${input.saleId} FOR UPDATE
    `;

    const sale = await tx.sale.findUnique({
      where: { id: input.saleId },
      include: {
        items: {
          include: { product: { select: { id: true, name: true, barcode: true } } },
        },
        payment: true,
      },
    });
    if (!sale) {
      throw new SaleReturnError("Sale not found.", "not_found");
    }
    if (sale.status === "cancelled") {
      throw new SaleReturnError(
        "This sale was already cancelled and restocked.",
        "conflict",
      );
    }

    const item = sale.items.find((entry) => entry.id === input.saleItemId);
    if (!item) {
      throw new SaleReturnError(
        "This product is not part of this sale.",
        "not_found",
      );
    }

    const reference = returnReference(sale.id, item.id);
    const alreadyReturned = await tx.stockMovement.findFirst({
      where: { saleItemId: item.id, reference },
      select: { id: true },
    });
    if (alreadyReturned) {
      throw new SaleReturnError(
        "This product was already returned to stock.",
        "conflict",
      );
    }

    let matchesSale = item.product.barcode === barcode;
    if (!matchesSale) {
      const label = await tx.productBarcode.findFirst({
        where: { barcode, productId: item.productId, saleId: sale.id },
        select: { id: true },
      });
      matchesSale = Boolean(label);
    }
    if (!matchesSale) {
      throw new SaleReturnError(
        "This barcode was not sold in this sale. Scan the sold product label.",
        "bad_request",
      );
    }

    const product = await tx.product.update({
      where: { id: item.productId },
      data: { quantity: { increment: item.quantity } },
      select: { quantity: true },
    });

    await tx.stockMovement.create({
      data: {
        productId: item.productId,
        saleItemId: item.id,
        quantity: item.quantity,
        movementType: "IN",
        performedById: input.actorId,
        reference,
        notes: `Returned to stock from sale #${sale.id.toString()}`,
      },
    });

    // Release only the labels this line consumed, never every label of the
    // product (another pending line of the same product keeps its own).
    const releasedScanned = await tx.productBarcode.updateMany({
      where: {
        saleId: sale.id,
        productId: item.productId,
        isPrimary: false,
        barcode,
      },
      data: { soldAt: null, saleId: null },
    });
    if (releasedScanned.count === 0) {
      // A primary product code was scanned: release the line's quantity of
      // sold unit labels FIFO, like checkout consumed them.
      const unitLabels = await tx.productBarcode.findMany({
        where: {
          saleId: sale.id,
          productId: item.productId,
          isPrimary: false,
        },
        orderBy: [{ createdAt: "asc" }, { barcode: "asc" }],
        take: Math.max(1, item.quantity),
        select: { id: true },
      });
      if (unitLabels.length > 0) {
        await tx.productBarcode.updateMany({
          where: { id: { in: unitLabels.map((label) => label.id) } },
          data: { soldAt: null, saleId: null },
        });
      }
    }

    const returnedLines = await tx.stockMovement.count({
      where: {
        saleItemId: { in: sale.items.map((entry) => entry.id) },
        reference: {
          startsWith: `${RETURN_REFERENCE_PREFIX}${sale.id.toString()}-ITEM-`,
        },
      },
    });
    const saleFullyReturned = returnedLines >= sale.items.length;

    if (saleFullyReturned) {
      await tx.sale.update({
        where: { id: sale.id },
        data: { status: "cancelled", paymentConfirmed: false },
      });
      if (sale.payment) {
        await tx.payment.update({
          where: { id: sale.payment.id },
          data: { status: "refunded" },
        });
      }
      // Any remaining labels of the sale go back on the shelf.
      await releaseSaleBarcodes(tx, sale.id);
    }

    return {
      saleItemId: item.id.toString(),
      productId: item.productId.toString(),
      productName: item.product.name,
      quantity: item.quantity,
      productQuantity: product.quantity,
      saleFullyReturned,
    };
  });
}
