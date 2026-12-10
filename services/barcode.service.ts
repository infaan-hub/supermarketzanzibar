// Barcode service: resolve, list, create, and remove Code 128 labels.
//
// `Product.barcode` remains the primary scan code for backwards compatibility.
// `ProductBarcode` adds pack/unit labels (a carton of 12, a shelf label, ...).

import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { normalizeBarcode } from "@/lib/barcodes";

export type BarcodeSource = "product_barcodes" | "product";

export interface BarcodeLookupResult {
  barcode: string;
  barcodeType: string;
  source: BarcodeSource;
  packaging: {
    unitId: string;
    quantityMultiplier: number;
    isPrimary: boolean;
  };
  product: {
    id: string;
    name: string;
    slug: string;
    category: { id: string; name: string } | null;
    unitPrice: string;
    price: string;
    stock: number;
    isActive: boolean;
  };
  price: string;
  stock: number;
  availableUnits: number;
  inStock: boolean;
  /** True when this exact stock-unit label was already sold. */
  isSold: boolean;
}

export class BarcodeError extends Error {
  constructor(
    message: string,
    public code: "not_found" | "conflict" | "unavailable" | "bad_request",
  ) {
    super(message);
    this.name = "BarcodeError";
  }
}

export function isMissingBarcodeTable(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2021" || error.code === "P2022")
  );
}

function toUnitId(unitId: string | null | undefined): string {
  return unitId?.trim() || "each";
}

type ProductBarcodeWithProduct = Prisma.ProductBarcodeGetPayload<{
  include: { product: { include: { category: true } } };
}>;

/** Resolve a scanned barcode to a sellable product line. */
export async function resolveBarcode(
  rawBarcode: string,
): Promise<BarcodeLookupResult | null> {
  const barcode = normalizeBarcode(rawBarcode);

  let record: ProductBarcodeWithProduct | null = null;

  try {
    record = await prisma.productBarcode.findUnique({
      where: { barcode },
      include: { product: { include: { category: true } } },
    });
  } catch (error) {
    if (!isMissingBarcodeTable(error)) throw error;
  }

  // Labels printed before the compact per-unit codes were introduced keep
  // their original value in `legacyBarcode`; either value resolves the row.
  if (!record) {
    try {
      record = await prisma.productBarcode.findUnique({
        where: { legacyBarcode: barcode },
        include: { product: { include: { category: true } } },
      });
    } catch (error) {
      if (!isMissingBarcodeTable(error)) throw error;
    }
  }

  const product =
    record?.product ??
    (await prisma.product.findUnique({
      where: { barcode },
      include: { category: true },
    }));

  if (!product) return null;

  const quantityMultiplier = record?.quantityMultiplier ?? new Prisma.Decimal(1);
  const unitPrice = new Prisma.Decimal(product.price);
  const packagePrice = unitPrice.times(quantityMultiplier);
  const isSold = Boolean(record?.soldAt) && !record?.isPrimary;
  const availableUnits =
    !isSold && quantityMultiplier.gt(0)
      ? new Prisma.Decimal(product.quantity)
          .div(quantityMultiplier)
          .floor()
          .toNumber()
      : 0;

  return {
    barcode,
    barcodeType: record?.barcodeType ?? "code128",
    source: record ? "product_barcodes" : "product",
    packaging: {
      unitId: toUnitId(record?.unitId),
      quantityMultiplier: quantityMultiplier.toNumber(),
      isPrimary: record?.isPrimary ?? true,
    },
    product: {
      id: product.id.toString(),
      name: product.name,
      slug: product.slug,
      category: product.category
        ? { id: product.category.id.toString(), name: product.category.name }
        : null,
      unitPrice: unitPrice.toFixed(2),
      price: packagePrice.toFixed(2),
      stock: product.quantity,
      isActive: product.isActive,
    },
    price: packagePrice.toFixed(2),
    stock: product.quantity,
    availableUnits,
    inStock: product.isActive && !isSold && availableUnits > 0,
    isSold,
  };
}

const barcodeSelect = {
  id: true,
  barcode: true,
  barcodeType: true,
  unitId: true,
  quantityMultiplier: true,
  isPrimary: true,
  createdAt: true,
} satisfies Prisma.ProductBarcodeSelect;

/** List all unsold labels attached to a product, primary label first. */
export async function listProductBarcodes(productId: bigint) {
  try {
    return await prisma.productBarcode.findMany({
      where: { productId, soldAt: null },
      select: barcodeSelect,
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    });
  } catch (error) {
    if (!isMissingBarcodeTable(error)) throw error;
    // Legacy database without the sold-state migration: every label is unsold.
    try {
      return await prisma.productBarcode.findMany({
        where: { productId },
        select: barcodeSelect,
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      });
    } catch (fallbackError) {
      if (isMissingBarcodeTable(fallbackError)) return [];
      throw fallbackError;
    }
  }
}

/**
 * Allocate compact printed codes for per-unit labels.
 *
 * The sequence starts at 900000000001, so every code is 12 digits and stays
 * within roughly 101 Code 128 modules — about 0.27mm per module even on a
 * 30x20mm card. The database sequence keeps concurrent terminals unique
 * without a read-modify-write loop.
 */
export async function generateUnitBarcodes(
  count: number,
  client: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<string[]> {
  if (count <= 0) return [];
  const rows = await client.$queryRaw<Array<{ value: string }>>`
    SELECT nextval('supermarketzanzibar_unit_barcode_seq')::text AS value
    FROM generate_series(1, ${count})
  `;
  return rows.map((row) => row.value);
}

/**
 * Generate any missing per-unit stock labels so unsold unit labels match
 * the product quantity. Stock can also increase through adjustments and
 * barcode stock movements, which historically did not create labels —
 * this reconciles that drift (e.g. legacy products) idempotently. The
 * product row is locked so concurrent calls cannot double-generate.
 */
export async function ensureUnsoldUnitBarcodes(
  productId: bigint,
): Promise<void> {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM supermarketzanzibar_product WHERE id = ${productId} FOR UPDATE
      `;

      const product = await tx.product.findUnique({
        where: { id: productId },
        select: { barcode: true, quantity: true },
      });
      if (!product || product.quantity <= 0 || !product.barcode) return;

      const existing = await tx.productBarcode.count({
        where: {
          productId,
          isPrimary: false,
          quantityMultiplier: 1,
          soldAt: null,
        },
      });
      const missing = product.quantity - existing;
      if (missing <= 0) return;

      let barcodes: string[];
      try {
        barcodes = await generateUnitBarcodes(missing, tx);
      } catch {
        // Legacy database without the compact-code sequence: keep creating
        // labels with the old long format so stock still reconciles.
        barcodes = Array.from(
          { length: missing },
          (_, index) =>
            `${product.barcode}-${randomUUID().slice(0, 8).toUpperCase()}-${existing + index + 1}`,
        );
      }

      for (const barcode of barcodes) {
        await tx.productBarcode.create({
          data: {
            productId,
            barcode,
            isPrimary: false,
          },
        });
      }
    });
  } catch (error) {
    if (!isMissingBarcodeTable(error)) throw error;
    // Legacy database without the label table: nothing to reconcile.
  }
}

/** List all active product + pack labels for the bulk label print studio.
 * When `supermarketId` is given, only that supermarket's own products are
 * listed — there is no shared catalogue. Callers resolve the effective
 * scope server-side (see `lib/supermarket-access`). */
export async function listAllBarcodes(supermarketId?: bigint) {
  const products = await prisma.product.findMany({
    where: {
      isActive: true,
      ...(supermarketId ? { supermarketId } : {}),
    },
    select: {
      id: true,
      name: true,
      barcode: true,
      barcodeLabelSize: true,
      price: true,
      quantity: true,
      category: { select: { id: true, name: true } },
      supermarket: {
        select: {
          id: true,
          name: true,
          location: true,
          phone: true,
          imageName: true,
          imageContentType: true,
          updatedAt: true,
        },
      },
    },
    orderBy: { name: "asc" },
  });

  let extraLabels: Array<{
    id: string;
    productId: bigint;
    barcode: string;
    barcodeType: string;
    unitId: string | null;
    quantityMultiplier: Prisma.Decimal;
    isPrimary: boolean;
    createdAt: Date;
  }> = [];

  try {
    extraLabels = await prisma.productBarcode.findMany({
      where: { product: { isActive: true }, soldAt: null },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    });
  } catch (error) {
    if (!isMissingBarcodeTable(error)) throw error;
    try {
      extraLabels = await prisma.productBarcode.findMany({
        where: { product: { isActive: true } },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      });
    } catch (fallbackError) {
      if (!isMissingBarcodeTable(fallbackError)) throw fallbackError;
    }
  }

  const productById = new Map(products.map((p) => [p.id.toString(), p]));
  const seen = new Set<string>();
  const rows: Array<{
    id: string;
    productId: string;
    productName: string;
    categoryName: string | null;
    supermarket: {
      id: string;
      name: string;
      location: string;
      phone: string;
      image_url: string | null;
    } | null;
    price: number;
    stock: number;
    barcode: string;
    barcodeLabelSize: string;
    barcodeType: string;
    unitId: string;
    quantityMultiplier: number;
    isPrimary: boolean;
  }> = [];

  const supermarketFor = (product: (typeof products)[number]) =>
    product.supermarket
      ? {
          id: product.supermarket.id.toString(),
          name: product.supermarket.name,
          location: product.supermarket.location,
          phone: product.supermarket.phone,
          image_url:
            product.supermarket.imageName ||
            product.supermarket.imageContentType
              ? `/api/admin/supermarkets/${product.supermarket.id.toString()}/image?v=${product.supermarket.updatedAt.getTime()}`
              : null,
        }
      : null;

  for (const label of extraLabels) {
    const product = productById.get(label.productId.toString());
    if (!product) continue;
    seen.add(label.barcode);
    const multiplier = Number(label.quantityMultiplier);
    rows.push({
      id: label.id,
      productId: product.id.toString(),
      productName: product.name,
      categoryName: product.category?.name ?? null,
      supermarket: supermarketFor(product),
      price: Number(product.price) * multiplier,
      stock: product.quantity,
      barcode: label.barcode,
      barcodeLabelSize: product.barcodeLabelSize,
      barcodeType: label.barcodeType,
      unitId: toUnitId(label.unitId),
      quantityMultiplier: multiplier,
      isPrimary: label.isPrimary,
    });
  }

  for (const product of products) {
    if (!product.barcode || seen.has(product.barcode)) continue;
    rows.push({
      id: `primary-${product.id.toString()}`,
      productId: product.id.toString(),
      productName: product.name,
      categoryName: product.category?.name ?? null,
      supermarket: supermarketFor(product),
      price: Number(product.price),
      stock: product.quantity,
      barcode: product.barcode,
      barcodeLabelSize: product.barcodeLabelSize,
      barcodeType: "code128",
      unitId: "each",
      quantityMultiplier: 1,
      isPrimary: true,
    });
  }

  return rows;
}

export interface CreateProductBarcodeInput {
  productId: bigint;
  barcode: string;
  barcodeType?: string;
  unitId?: string | null;
  quantityMultiplier?: Prisma.Decimal | number | string;
  isPrimary?: boolean;
}

/** Attach a new Code 128 label (pack size or internal shelf label). */
export async function createProductBarcode(input: CreateProductBarcodeInput) {
  const barcode = normalizeBarcode(input.barcode);
  const product = await prisma.product.findUnique({
    where: { id: input.productId },
    select: { id: true, barcode: true },
  });

  if (!product) {
    throw new BarcodeError("Product not found.", "not_found");
  }

  const [existingLabel, existingProduct] = await Promise.allSettled([
    prisma.productBarcode.findUnique({ where: { barcode } }),
    prisma.product.findUnique({ where: { barcode } }),
  ]);

  if (existingLabel.status === "rejected") {
    if (isMissingBarcodeTable(existingLabel.reason)) {
      throw new BarcodeError(
        "Barcode labels are not available yet. Run the database migration.",
        "unavailable",
      );
    }
    throw existingLabel.reason;
  }
  if (existingProduct.status === "rejected") {
    throw existingProduct.reason;
  }

  if (existingLabel.value) {
    throw new BarcodeError("This barcode is already assigned.", "conflict");
  }
  if (existingProduct.value && existingProduct.value.id !== input.productId) {
    throw new BarcodeError(
      "This barcode already belongs to another product.",
      "conflict",
    );
  }

  const isPrimary = input.isPrimary ?? barcode === product.barcode;
  const quantityMultiplier = new Prisma.Decimal(
    input.quantityMultiplier ?? 1,
  );

  try {
    return await prisma.$transaction(async (tx) => {
      if (isPrimary) {
        await tx.productBarcode.updateMany({
          where: { productId: input.productId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      return tx.productBarcode.create({
        data: {
          productId: input.productId,
          barcode,
          barcodeType: input.barcodeType ?? "code128",
          unitId: input.unitId?.trim() || null,
          quantityMultiplier,
          isPrimary,
        },
        select: barcodeSelect,
      });
    });
  } catch (error) {
    if (isMissingBarcodeTable(error)) {
      throw new BarcodeError(
        "Barcode labels are not available yet. Run the database migration.",
        "unavailable",
      );
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new BarcodeError("This barcode is already assigned.", "conflict");
    }
    throw error;
  }
}

/** Delete a non-primary pack/shelf barcode label. */
export async function deleteProductBarcode(id: string) {
  try {
    const existing = await prisma.productBarcode.findUnique({
      where: { id },
      select: { id: true, isPrimary: true },
    });
    if (!existing) {
      throw new BarcodeError("Barcode label not found.", "not_found");
    }
    if (existing.isPrimary) {
      throw new BarcodeError(
        "Primary product barcode cannot be deleted.",
        "bad_request",
      );
    }
    await prisma.productBarcode.delete({ where: { id } });
  } catch (error) {
    if (error instanceof BarcodeError) throw error;
    if (isMissingBarcodeTable(error)) {
      throw new BarcodeError(
        "Barcode labels table is not available yet.",
        "unavailable",
      );
    }
    throw error;
  }
}
