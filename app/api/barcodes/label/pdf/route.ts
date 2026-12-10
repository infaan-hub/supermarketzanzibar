// GET /api/barcodes/label/pdf?value=... - download a Code 128 label as PDF.
//
// Renders a premium, print-ready label card (white stock, brand-green accent)
// with the store badge, product name, price and Code 128 barcode at the
// product's selected card size (30x20mm or 40x25mm), then assembles it into
// a single-page PDF with pdf-lib.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isValidCode128, normalizeBarcode } from "@/lib/barcodes";
import { badRequest, serverError } from "@/lib/http";
import {
  normalizeBarcodeLabelSize,
  renderBarcodeLabelsPdf,
  type BarcodeLabelSize,
} from "@/lib/barcode-label-pdf";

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
  const value = normalizeBarcode(
    searchParams.get("value") ??
      searchParams.get("barcode") ??
      searchParams.get("code"),
  );

  if (!isValidCode128(value)) {
    return badRequest(
      "A label value of 1-80 printable ASCII characters is required.",
    );
  }

  let productName: string | null = null;
  let priceLabel: string | null = null;
  let storeName: string | null = null;
  let storeLocation: string | null = null;
  let storeImage: Uint8Array | null = null;
  let size: BarcodeLabelSize = normalizeBarcodeLabelSize(null);
  let printedValue = value;

  try {
    const label =
      (await prisma.productBarcode
        .findUnique({
          where: { barcode: value },
          include: {
            product: {
              include: {
                supermarket: {
                  select: {
                    name: true,
                    location: true,
                    imageData: true,
                  },
                },
              },
            },
          },
        })
        .catch(() => null)) ??
      // Labels printed before compact per-unit codes keep the old long value
      // as an alias; reprint them with the compact code that scans reliably
      // on small cards.
      (await prisma.productBarcode
        .findUnique({
          where: { legacyBarcode: value },
          include: {
            product: {
              include: {
                supermarket: {
                  select: {
                    name: true,
                    location: true,
                    imageData: true,
                  },
                },
              },
            },
          },
        })
        .catch(() => null));
    const product =
      label?.product ??
      (await prisma.product.findUnique({
        where: { barcode: value },
        include: {
          supermarket: {
            select: {
              name: true,
              location: true,
              imageData: true,
            },
          },
        },
      }));

    if (label?.legacyBarcode === value && label.barcode) {
      printedValue = label.barcode;
    }

    if (product) {
      productName = product.name;
      priceLabel = formatPrice(product.price);
      storeName = product.supermarket?.name ?? null;
      storeLocation = product.supermarket?.location ?? null;
      storeImage = product.supermarket?.imageData ?? null;
      size = normalizeBarcodeLabelSize(product.barcodeLabelSize);
    }
  } catch {
    // A barcode-only label is still generated when the product lookup fails.
  }

  try {
    const bytes = await renderBarcodeLabelsPdf([
      {
        value: printedValue,
        productName,
        priceLabel,
        storeName,
        storeLocation,
        storeImage,
        size,
      },
    ]);
    const safeValue =
      value.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 40) || "label";

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="barcode-${safeValue}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Barcode PDF generation failed:", error);
    return serverError("Unable to generate this barcode PDF.");
  }
}
