// GET /api/barcodes/label/pdf?value=... - download a Code 128 label as PDF.
//
// Renders a premium, print-ready label card (white stock, brand-green accent)
// with the product name, category, price and Code 128 barcode, then assembles
// it into a single-page PDF with pdf-lib.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isValidCode128, normalizeBarcode } from "@/lib/barcodes";
import { badRequest, serverError } from "@/lib/http";
import { renderBarcodeLabelsPdf } from "@/lib/barcode-label-pdf";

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
  let categoryName: string | null = null;
  let priceLabel: string | null = null;
  let supermarket: {
    name: string;
    location: string;
    phone: string;
    logoData: Uint8Array | null;
    logoContentType: string | null;
  } | null = null;

  try {
    const label = await prisma.productBarcode
      .findUnique({
        where: { barcode: value },
        include: {
          product: {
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
          },
        },
      })
      .catch(() => null);
    const product =
      label?.product ??
      (await prisma.product.findUnique({
        where: { barcode: value },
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
      }));

    if (product) {
      productName = product.name;
      categoryName = product.category?.name ?? null;
      priceLabel = formatPrice(product.price);
      if (product.supermarket) {
        supermarket = {
          name: product.supermarket.name,
          location: product.supermarket.location,
          phone: product.supermarket.phone,
          logoData: product.supermarket.imageData
            ? new Uint8Array(product.supermarket.imageData)
            : null,
          logoContentType: product.supermarket.imageContentType || null,
        };
      }
    }
  } catch {
    // A barcode-only label is still generated when the product lookup fails.
  }

  try {
    const bytes = await renderBarcodeLabelsPdf([
      { value, productName, categoryName, priceLabel, supermarket },
    ]);
    const safeValue =
      value.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 40) || "label";

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="barcode-${safeValue}.pdf"`,
        "Cache-Control": "public, max-age=300, stale-while-revalidate=60",
      },
    });
  } catch (error) {
    console.error("Barcode PDF generation failed:", error);
    return serverError("Unable to generate this barcode PDF.");
  }
}
