// Barcode-level sale helpers.
//
// The market POS scans one label per physical unit. Checkout uses these
// helpers to resolve every scanned code, build authoritative sale lines from
// PostgreSQL prices, and stamp the exact labels as sold inside the same
// transaction as the stock deduction. Older product-quantity checkouts
// consume unsold unit labels FIFO so the barcode viewer stays in sync
// with stock.

import { Prisma } from "@prisma/client";
import { normalizeBarcode } from "@/lib/barcodes";
import { isMissingBarcodeTable } from "@/services/barcode.service";

export type BarcodeSaleErrorCode =
  | "invalid"
  | "not_found"
  | "sold"
  | "inactive";

export class BarcodeSaleError extends Error {
  constructor(
    message: string,
    public code: BarcodeSaleErrorCode = "invalid",
  ) {
    super(message);
    this.name = "BarcodeSaleError";
  }
}

export interface ResolvedScannedBarcode {
  barcode: string;
  productId: bigint;
  productName: string;
  unitPrice: Prisma.Decimal;
  stock: number;
  isActive: boolean;
  quantityMultiplier: number;
  unitId: string | null;
  isPrimary: boolean;
  recordId: string | null;
}

const productSelect = {
  id: true,
  name: true,
  price: true,
  quantity: true,
  isActive: true,
  barcode: true,
} satisfies Prisma.ProductSelect;

const barcodeSelect = {
  id: true,
  productId: true,
  barcode: true,
  unitId: true,
  quantityMultiplier: true,
  isPrimary: true,
  soldAt: true,
  product: { select: productSelect },
} satisfies Prisma.ProductBarcodeSelect;

const barcodeSelectWithoutSoldAt = {
  id: true,
  productId: true,
  barcode: true,
  unitId: true,
  quantityMultiplier: true,
  isPrimary: true,
  product: { select: productSelect },
} satisfies Prisma.ProductBarcodeSelect;

type BarcodeRecord = Prisma.ProductBarcodeGetPayload<{
  select: typeof barcodeSelect;
}>;

async function findBarcodeRecord(
  tx: Prisma.TransactionClient,
  barcode: string,
): Promise<BarcodeRecord | null> {
  let missingColumn = false;

  try {
    const direct = await tx.productBarcode.findUnique({
      where: { barcode },
      select: barcodeSelect,
    });
    if (direct) return direct;
  } catch (error) {
    if (!isMissingBarcodeTable(error)) throw error;
    missingColumn = true;
  }

  // Labels printed before the compact per-unit codes keep their old value in
  // `legacyBarcode`; scanning either value resolves the same row.
  if (!missingColumn) {
    try {
      const legacy = await tx.productBarcode.findUnique({
        where: { legacyBarcode: barcode },
        select: barcodeSelect,
      });
      if (legacy) return legacy;
    } catch (error) {
      if (!isMissingBarcodeTable(error)) throw error;
      missingColumn = true;
    }
  }

  if (!missingColumn) return null;

  // The sold-state or legacy-code migration has not been applied yet. Treat
  // every label as unsold so checkout still works on a legacy database.
  try {
    const record = await tx.productBarcode.findUnique({
      where: { barcode },
      select: barcodeSelectWithoutSoldAt,
    });
    return record ? { ...record, soldAt: null } : null;
  } catch (fallbackError) {
    if (isMissingBarcodeTable(fallbackError)) return null;
    throw fallbackError;
  }
}

/** Resolve every scanned code to its product and packaging details. */
export async function resolveScannedBarcodes(
  tx: Prisma.TransactionClient,
  rawBarcodes: string[],
): Promise<ResolvedScannedBarcode[]> {
  const resolved: ResolvedScannedBarcode[] = [];
  const seen = new Set<string>();

  for (const raw of rawBarcodes) {
    const barcode = normalizeBarcode(raw);
    if (!barcode) {
      throw new BarcodeSaleError("A scanned barcode is empty.", "invalid");
    }

    if (seen.has(barcode)) {
      throw new BarcodeSaleError(
        `Barcode ${barcode} was scanned more than once.`,
        "invalid",
      );
    }
    seen.add(barcode);

    const record = await findBarcodeRecord(tx, barcode);

    if (record) {
      if (!record.isPrimary && record.soldAt) {
        throw new BarcodeSaleError(
          `Barcode ${barcode} has already been sold.`,
          "sold",
        );
      }

      resolved.push({
        barcode,
        productId: record.productId,
        productName: record.product.name,
        unitPrice: new Prisma.Decimal(record.product.price),
        stock: record.product.quantity,
        isActive: record.product.isActive,
        quantityMultiplier: Number(record.quantityMultiplier) || 1,
        unitId: record.unitId,
        isPrimary: record.isPrimary,
        recordId: record.id,
      });
      continue;
    }

    const product = await tx.product.findUnique({
      where: { barcode },
      select: productSelect,
    });
    if (!product) {
      throw new BarcodeSaleError(
        `No product matches barcode "${barcode}".`,
        "not_found",
      );
    }

    resolved.push({
      barcode,
      productId: product.id,
      productName: product.name,
      unitPrice: new Prisma.Decimal(product.price),
      stock: product.quantity,
      isActive: product.isActive,
      quantityMultiplier: 1,
      unitId: "each",
      isPrimary: true,
      recordId: null,
    });
  }

  return resolved;
}

async function findUnsoldUnitLabels(
  tx: Prisma.TransactionClient,
  productId: bigint,
  take: number,
): Promise<Array<{ id: string }>> {
  try {
    return await tx.productBarcode.findMany({
      where: {
        productId,
        isPrimary: false,
        quantityMultiplier: 1,
        soldAt: null,
      },
      orderBy: { createdAt: "asc" },
      take,
      select: { id: true },
    });
  } catch (error) {
    if (!isMissingBarcodeTable(error)) throw error;
    try {
      return await tx.productBarcode.findMany({
        where: { productId, isPrimary: false, quantityMultiplier: 1 },
        orderBy: { createdAt: "asc" },
        take,
        select: { id: true },
      });
    } catch (fallbackError) {
      if (isMissingBarcodeTable(fallbackError)) return [];
      throw fallbackError;
    }
  }
}

async function markUnitBarcodesSold(
  tx: Prisma.TransactionClient,
  saleId: bigint,
  quantities: Map<bigint, number>,
): Promise<void> {
  for (const [productId, rawQuantity] of quantities) {
    let remaining = Math.max(0, Math.ceil(rawQuantity));
    if (remaining === 0) continue;

    // A concurrent terminal may consume some of the labels between the read
    // and the update. Re-select the shortfall a few times so every sold unit
    // gets a distinct sold label whenever stock labels exist.
    for (let attempt = 0; attempt < 3 && remaining > 0; attempt += 1) {
      const labels = await findUnsoldUnitLabels(tx, productId, remaining);
      if (labels.length === 0) break;

      try {
        const marked = await tx.productBarcode.updateMany({
          where: { id: { in: labels.map((label) => label.id) }, soldAt: null },
          data: { soldAt: new Date(), saleId },
        });
        remaining -= marked.count;
      } catch (error) {
        if (!isMissingBarcodeTable(error)) throw error;
        break;
      }
    }
  }
}

/**
 * Stamp the scanned labels (and one unsold unit label per base unit for
 * primary/pack scans) as sold.
 */
export async function markScannedBarcodesSold(
  tx: Prisma.TransactionClient,
  saleId: bigint,
  scans: ResolvedScannedBarcode[],
): Promise<void> {
  const exactIds = new Set<string>();
  const unitQuantities = new Map<bigint, number>();

  for (const scan of scans) {
    if (scan.recordId && !scan.isPrimary) {
      exactIds.add(scan.recordId);
    }

    // A primary product code or a multi-unit pack code has no dedicated
    // per-unit label, so consume the matching number of unit labels FIFO.
    if (scan.isPrimary || scan.quantityMultiplier > 1) {
      unitQuantities.set(
        scan.productId,
        (unitQuantities.get(scan.productId) ?? 0) +
          Math.max(1, Math.ceil(scan.quantityMultiplier)),
      );
    }
  }

  if (exactIds.size > 0) {
    try {
      const marked = await tx.productBarcode.updateMany({
        where: { id: { in: Array.from(exactIds) }, soldAt: null },
        data: { soldAt: new Date(), saleId },
      });
      if (marked.count !== exactIds.size) {
        throw new BarcodeSaleError(
          "One or more scanned labels were just sold by another terminal.",
          "sold",
        );
      }
    } catch (error) {
      if (error instanceof BarcodeSaleError) throw error;
      if (!isMissingBarcodeTable(error)) throw error;
    }
  }

  await markUnitBarcodesSold(tx, saleId, unitQuantities);
}

/**
 * Consume unsold unit labels for a product-quantity sale (old POS flow).
 *
 * Labels already linked to this sale are counted first so a repeat call
 * cannot consume a second set of labels.
 */
export async function markSaleBarcodesSold(
  tx: Prisma.TransactionClient,
  saleId: bigint,
  productQuantities: Map<bigint, number>,
): Promise<void> {
  const reservedCounts = new Map<bigint, number>();

  try {
    const reserved = await tx.productBarcode.findMany({
      where: { saleId, isPrimary: false, quantityMultiplier: 1 },
      select: { productId: true },
    });
    for (const label of reserved) {
      reservedCounts.set(
        label.productId,
        (reservedCounts.get(label.productId) ?? 0) + 1,
      );
    }
  } catch (error) {
    if (!isMissingBarcodeTable(error)) throw error;
  }

  const remaining = new Map<bigint, number>();
  for (const [productId, rawQuantity] of productQuantities) {
    const quantity = Math.max(0, Math.ceil(rawQuantity));
    const alreadyReserved = reservedCounts.get(productId) ?? 0;
    const missing = Math.max(0, quantity - alreadyReserved);
    if (missing > 0) remaining.set(productId, missing);
  }

  await markUnitBarcodesSold(tx, saleId, remaining);
}

/** Release labels when a sale is cancelled so they can be sold again. */
export async function releaseSaleBarcodes(
  tx: Prisma.TransactionClient,
  saleId: bigint,
): Promise<void> {
  try {
    await tx.productBarcode.updateMany({
      where: { saleId },
      data: { soldAt: null, saleId: null },
    });
  } catch (error) {
    if (!isMissingBarcodeTable(error)) throw error;
  }
}
