// Server-side Code 128 label PDF rendering.
//
// Each label is a 100mm x 62mm premium card (white stock, brand-green accent)
// carrying the product name, category, price, barcode image and mono caption.
// Shared by the single-label and combined product-label PDF routes.

import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import bwipjs from "bwip-js/node";

const MM = 2.834645669291339;
const mm = (value: number) => value * MM;

const BRAND_GREEN = rgb(0.298, 0.686, 0.314); // #4CAF50
const INK = rgb(0.11, 0.11, 0.12); // #1c1c1e
const MUTED = rgb(0.61, 0.64, 0.69); // #9ca3af
const HAIRLINE = rgb(0.88, 0.89, 0.9);

export interface BarcodeLabelData {
  value: string;
  productName?: string | null;
  categoryName?: string | null;
  priceLabel?: string | null;
  /** Assigned supermarket branding printed small at the top of the label. */
  supermarket?: {
    name: string;
    location: string;
    phone: string;
    logoData?: Uint8Array | null;
    logoContentType?: string | null;
  } | null;
}

interface LabelFonts {
  regular: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
}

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

function drawLabel(
  page: PDFPage,
  label: BarcodeLabelData,
  image: PDFImage,
  fonts: LabelFonts,
  logoImage?: PDFImage,
) {
  const { regular, bold, mono } = fonts;
  const pageWidth = page.getWidth();
  const pageHeight = page.getHeight();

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
  const priceLabel = label.priceLabel ?? null;
  const priceWidth = priceLabel
    ? bold.widthOfTextAtSize(priceLabel, 11)
    : 0;
  const titleMaxWidth = innerWidth - (priceWidth > 0 ? priceWidth + mm(6) : 0);

  const supermarket = label.supermarket ?? null;
  const hasSupermarket = Boolean(supermarket?.name);
  const titleY = pageHeight - mm(hasSupermarket ? 19 : 13);
  const categoryY = pageHeight - mm(hasSupermarket ? 23 : 17.5);

  if (hasSupermarket && supermarket) {
    const textX = innerLeft + (logoImage ? mm(8) : 0);
    if (logoImage) {
      page.drawImage(logoImage, {
        x: innerLeft,
        y: pageHeight - mm(15),
        width: mm(6),
        height: mm(6),
      });
    }
    page.drawText(
      fitText(supermarket.name, bold, 7.5, innerRight - textX),
      {
        x: textX,
        y: pageHeight - mm(11.5),
        size: 7.5,
        font: bold,
        color: INK,
      },
    );
    const sub = [supermarket.location, supermarket.phone]
      .filter(Boolean)
      .join(" · ");
    if (sub) {
      page.drawText(fitText(sub, regular, 6.5, innerRight - textX), {
        x: textX,
        y: pageHeight - mm(15),
        size: 6.5,
        font: regular,
        color: MUTED,
      });
    }
  }

  page.drawText(
    fitText(label.productName ?? "Product barcode", bold, 11, titleMaxWidth),
    {
      x: innerLeft,
      y: titleY,
      size: 11,
      font: bold,
      color: INK,
    },
  );

  if (label.categoryName) {
    page.drawText(
      fitText(label.categoryName, regular, 7.5, titleMaxWidth),
      {
        x: innerLeft,
        y: categoryY,
        size: 7.5,
        font: regular,
        color: MUTED,
      },
    );
  }

  if (priceLabel) {
    page.drawText(priceLabel, {
      x: innerRight - priceWidth,
      y: titleY,
      size: 11,
      font: bold,
      color: INK,
    });
  }

  const maxWidth = innerWidth;
  const maxHeight = mm(hasSupermarket ? 21 : 26);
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

  const caption = fitText(label.value, mono, 7.5, innerWidth);
  const captionWidth = mono.widthOfTextAtSize(caption, 7.5);
  page.drawText(caption, {
    x: (pageWidth - captionWidth) / 2,
    y: mm(6.8),
    size: 7.5,
    font: mono,
    color: MUTED,
  });
}

/** Render one label page per barcode and return the PDF bytes. */
export async function renderBarcodeLabelsPdf(
  labels: BarcodeLabelData[],
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(
    labels.length === 1
      ? `Barcode ${labels[0].value}`
      : "Product barcode labels",
  );
  pdf.setCreator("Supermarket Zanzibar");
  pdf.setProducer("Supermarket Zanzibar");

  const fonts: LabelFonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.Courier),
  };

  for (const label of labels) {
    const png = await bwipjs.toBuffer({
      bcid: "code128",
      text: label.value,
      scale: 3,
      height: 18,
      includetext: false,
      paddingwidth: 2,
      paddingheight: 2,
    });
    const image = await pdf.embedPng(png);
    let logoImage: PDFImage | undefined;
    const logoData = label.supermarket?.logoData;
    if (logoData && logoData.length > 0) {
      try {
        const contentType = label.supermarket?.logoContentType ?? "";
        if (contentType.includes("png")) {
          logoImage = await pdf.embedPng(logoData);
        } else if (
          contentType.includes("jpeg") ||
          contentType.includes("jpg")
        ) {
          logoImage = await pdf.embedJpg(logoData);
        }
      } catch {
        logoImage = undefined;
      }
    }
    const page = pdf.addPage([mm(100), mm(62)]);
    drawLabel(page, label, image, fonts, logoImage);
  }

  return pdf.save();
}
