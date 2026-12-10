// GET /api/barcodes/label/pdf/all?productId=... - download every barcode
// registered for one product as a single multi-page PDF.
//
// Each barcode — the primary product barcode first, then every stock label —
// gets its own card page at the product's selected size (30x20mm or 40x25mm),
// matching the individual label route.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, notFound, serverError } from "@/lib/http";
import {
  normalizeBarcodeLabelSize,
  renderBarcodeLabelsPdf,
} from "@/lib/barcode-label-pdf";
import { isMissingBarcodeTable } from "@/services/barcode.service";

function formatPrice(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  return new Intl.NumberFormat("en-TZ", {
    style: "currency",
    currency: "TZS",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawProductId = (searchParams.get("productId") ?? "").trim();

  if (!/^\d+$/.test(rawProductId)) {
    return badRequest("A valid productId is required.");
  }

  let productId: bigint;
  try {
    productId = BigInt(rawProductId);
  } catch {
    return badRequest("A valid productId is required.");
  }

  try {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: {
        supermarket: {
          select: {
            name: true,
            location: true,
            imageData: true,
          },
        },
      },
    });

    if (!product) {
      return notFound("Product not found.");
    }

    // Every label for the product: the primary barcode plus all per-unit
    // stock labels, primary first, without duplicates.
    let registeredLabels: Array<{ barcode: string }> = [];
    try {
      registeredLabels = await prisma.productBarcode.findMany({
        where: { productId, soldAt: null },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        select: { barcode: true },
      });
    } catch (error) {
      if (!isMissingBarcodeTable(error)) throw error;
      try {
        registeredLabels = await prisma.productBarcode.findMany({
          where: { productId },
          orderBy: { createdAt: "asc" },
          select: { barcode: true },
        });
      } catch (fallbackError) {
        if (!isMissingBarcodeTable(fallbackError)) throw fallbackError;
      }
    }

    const values = new Set<string>();
    if (product.barcode) values.add(product.barcode);
    for (const label of registeredLabels) {
      if (label.barcode) values.add(label.barcode);
    }

    if (values.size === 0) {
      return badRequest("This product has no barcodes to export.");
    }

    const priceLabel = formatPrice(product.price);
    const size = normalizeBarcodeLabelSize(product.barcodeLabelSize);
    const bytes = await renderBarcodeLabelsPdf(
      Array.from(values).map((value) => ({
        value,
        productName: product.name,
        priceLabel,
        storeName: product.supermarket?.name ?? null,
        storeLocation: product.supermarket?.location ?? null,
        storeImage: product.supermarket?.imageData ?? null,
        size,
      })),
    );

    const safeValue =
      (product.barcode || product.slug || "product")
        .replace(/[^A-Za-z0-9._-]+/g, "_")
        .slice(0, 40) || "product";

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="barcodes-${safeValue}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Combined barcode PDF generation failed:", error);
    return serverError("Unable to generate the barcode PDF.");
  }
}
