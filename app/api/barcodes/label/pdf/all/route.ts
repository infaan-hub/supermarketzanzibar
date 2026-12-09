// GET /api/barcodes/label/pdf/all?productId=... - download every stock
// barcode registered for one product as a single A4 PDF.
//
// The per-unit stock labels (primary product barcode excluded) are tiled
// 32 per A4 sheet (4 columns x 8 rows of 49 x 34.4mm small cards), so a
// product's whole label run can be printed on A4 stock and cut up. The
// per-label route keeps the 100mm x 62mm label-printer page size.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { badRequest, notFound, serverError } from "@/lib/http";
import { renderBarcodeLabelSheetPdf } from "@/lib/barcode-label-pdf";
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
        category: true,
        supermarket: {
          select: {
            name: true,
            location: true,
            phone: true,
            imageData: true,
            imageContentType: true,
          },
        },
      },
    });

    if (!product) {
      return notFound("Product not found.");
    }

    // Per-unit stock labels only: the primary product barcode is excluded
    // from the sheet (it stays available as a single-label download).
    let registeredLabels: Array<{ barcode: string }> = [];
    try {
      registeredLabels = await prisma.productBarcode.findMany({
        where: { productId, soldAt: null, isPrimary: false },
        orderBy: { createdAt: "asc" },
        select: { barcode: true },
      });
    } catch (error) {
      if (!isMissingBarcodeTable(error)) throw error;
      try {
        registeredLabels = await prisma.productBarcode.findMany({
          where: { productId, isPrimary: false },
          orderBy: { createdAt: "asc" },
          select: { barcode: true },
        });
      } catch (fallbackError) {
        if (!isMissingBarcodeTable(fallbackError)) throw fallbackError;
      }
    }

    const values = new Set<string>();
    for (const label of registeredLabels) {
      if (label.barcode) values.add(label.barcode);
    }

    if (values.size === 0) {
      return badRequest("This product has no stock barcodes to export.");
    }

    const priceLabel = formatPrice(product.price);
    const supermarket = product.supermarket
      ? {
          name: product.supermarket.name,
          location: product.supermarket.location,
          phone: product.supermarket.phone,
          logoData: product.supermarket.imageData
            ? new Uint8Array(product.supermarket.imageData)
            : null,
          logoContentType: product.supermarket.imageContentType || null,
        }
      : null;
    const bytes = await renderBarcodeLabelSheetPdf(
      Array.from(values).map((value) => ({
        value,
        productName: product.name,
        categoryName: product.category?.name ?? null,
        priceLabel,
        supermarket,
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
