// GET /api/barcodes/label/pdf/all?productId=... - download every barcode
// registered for one product as a single A4 PDF.
//
// The labels are tiled 16 per A4 sheet (2 columns x 8 rows, 99.1 x 33.9mm),
// so a product's whole label run can be printed on A4 label stock and cut up.
// The per-label route keeps the 100mm x 62mm label-printer page size.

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
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          select: { barcode: true },
        });
      } catch (fallbackError) {
        if (!isMissingBarcodeTable(fallbackError)) throw fallbackError;
      }
    }

    // Primary first, then every per-unit stock label, without duplicates.
    const values = new Set<string>();
    if (product.barcode) values.add(product.barcode);
    for (const label of registeredLabels) {
      if (label.barcode) values.add(label.barcode);
    }

    if (values.size === 0) {
      return badRequest("This product has no barcodes to export.");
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
