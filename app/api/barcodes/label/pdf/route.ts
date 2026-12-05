// GET /api/barcodes/label/pdf?value=... - download a Code 128 label as PDF.
//
// Renders a premium, print-ready label card (white stock, brand-green accent)
// with the product name, category, price and Code 128 barcode, then assembles
// it into a single-page PDF with pdf-lib.

import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import bwipjs from "bwip-js/node";
import { prisma } from "@/lib/db";
import { isValidCode128, normalizeBarcode } from "@/lib/barcodes";
import { badRequest, serverError } from "@/lib/http";

const MM = 2.834645669291339;
const mm = (value: number) => value * MM;

const BRAND_GREEN = rgb(0.298, 0.686, 0.314); // #4CAF50
const INK = rgb(0.11, 0.11, 0.12); // #1c1c1e
const MUTED = rgb(0.61, 0.64, 0.69); // #9ca3af
const HAIRLINE = rgb(0.88, 0.89, 0.9);

function fitText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let result = text;
  while (
    result.length > 1 &&
    font.widthOfTextAtSize(`${result}...`, size) > maxWidth
  ) {
    result = result.slice(0, -1);
  }
  return `${result}...`;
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

  try {
    const label = await prisma.productBarcode
      .findUnique({
        where: { barcode: value },
        include: { product: { include: { category: true } } },
      })
      .catch(() => null);
    const product =
      label?.product ??
      (await prisma.product.findUnique({
        where: { barcode: value },
        include: { category: true },
      }));

    if (product) {
      productName = product.name;
      categoryName = product.category?.name ?? null;
      priceLabel = new Intl.NumberFormat("en-TZ", {
        style: "currency",
        currency: "TZS",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(Number(product.price));
    }
  } catch {
    // A barcode-only label is still generated when the product lookup fails.
  }

  try {
    const png = await bwipjs.toBuffer({
      bcid: "code128",
      text: value,
      scale: 3,
      height: 18,
      includetext: false,
      paddingwidth: 2,
      paddingheight: 2,
    });

    const pdf = await PDFDocument.create();
    pdf.setTitle(`Barcode ${value}`);
    pdf.setCreator("Supermarket Zanzibar");
    pdf.setProducer("Supermarket Zanzibar");

    const pageWidth = mm(100);
    const pageHeight = mm(62);
    const page = pdf.addPage([pageWidth, pageHeight]);

    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const mono = await pdf.embedFont(StandardFonts.Courier);

    // Premium card: white stock, hairline frame and a brand-green accent bar.
    page.drawRectangle({
      x: mm(4),
      y: mm(4),
      width: pageWidth - mm(8),
      height: pageHeight - mm(8),
      color: rgb(1, 1, 1),
      borderColor: HAIRLINE,
      borderWidth: 0.8,
    });
    page.drawRectangle({
      x: mm(4),
      y: pageHeight - mm(7),
      width: pageWidth - mm(8),
      height: mm(1.2),
      color: BRAND_GREEN,
    });

    const innerLeft = mm(8);
    const innerRight = pageWidth - mm(8);
    const innerWidth = innerRight - innerLeft;
    const priceWidth = priceLabel
      ? bold.widthOfTextAtSize(priceLabel, 11)
      : 0;
    const titleMaxWidth = innerWidth - (priceWidth > 0 ? priceWidth + mm(6) : 0);

    page.drawText(fitText(productName ?? "Product barcode", bold, 11, titleMaxWidth), {
      x: innerLeft,
      y: pageHeight - mm(13),
      size: 11,
      font: bold,
      color: INK,
    });

    if (categoryName) {
      page.drawText(
        fitText(categoryName, regular, 7.5, titleMaxWidth),
        {
          x: innerLeft,
          y: pageHeight - mm(17.5),
          size: 7.5,
          font: regular,
          color: MUTED,
        },
      );
    }

    if (priceLabel) {
      page.drawText(priceLabel, {
        x: innerRight - priceWidth,
        y: pageHeight - mm(13),
        size: 11,
        font: bold,
        color: INK,
      });
    }

    const image = await pdf.embedPng(png);
    const maxWidth = innerWidth;
    const maxHeight = mm(26);
    const imageScale = Math.min(
      maxWidth / image.width,
      maxHeight / image.height,
    );
    const imageWidth = image.width * imageScale;
    const imageHeight = image.height * imageScale;
    page.drawImage(image, {
      x: (pageWidth - imageWidth) / 2,
      y: mm(11),
      width: imageWidth,
      height: imageHeight,
    });

    const caption = fitText(value, mono, 7.5, innerWidth);
    const captionWidth = mono.widthOfTextAtSize(caption, 7.5);
    page.drawText(caption, {
      x: (pageWidth - captionWidth) / 2,
      y: mm(6.8),
      size: 7.5,
      font: mono,
      color: MUTED,
    });

    const bytes = await pdf.save();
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
