// Server-side Code 128 label PDF rendering.
//
// Each label is a 100mm x 62mm premium card (white stock, brand-green accent)
// carrying the product name, category, price, barcode image and mono caption.
// Both barcode PDF routes render one card page per barcode, matching the
// original per-label card layout.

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

// Label-printer page geometry.
const LABEL_WIDTH = mm(100);
const LABEL_HEIGHT = mm(62);

const BRAND_GREEN = rgb(0.298, 0.686, 0.314); // #4CAF50
const INK = rgb(0.11, 0.11, 0.12); // #1c1c1e
const MUTED = rgb(0.61, 0.64, 0.69); // #9ca3af
const HAIRLINE = rgb(0.88, 0.89, 0.9);

export interface BarcodeLabelData {
  value: string;
  productName?: string | null;
  categoryName?: string | null;
  priceLabel?: string | null;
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

  // Product and price share the first line; category sits below.
  const titleY = pageHeight - mm(13);
  const categoryY = pageHeight - mm(17.5);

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

  // Centered barcode in the classic card proportions: up to 84mm wide and
  // 26mm tall, sitting 11mm above the page edge with the caption below.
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

  const caption = fitText(label.value, mono, 7.5, innerWidth);
  const captionWidth = mono.widthOfTextAtSize(caption, 7.5);
  page.drawText(caption, {
    x: (pageWidth - captionWidth) / 2,
    y: mm(6.8),
    size: 7.5,
    font: mono,
    color: INK,
  });
}

/** Render one 100x62mm label page per barcode. */
export async function renderBarcodeLabelsPdf(
  labels: BarcodeLabelData[],
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(
    labels.length === 1
      ? `Barcode ${labels[0].value}`
      : "Product barcode labels",
  );
  pdf.setCreator("Marketplace Zanzibar");
  pdf.setProducer("Marketplace Zanzibar");

  const fonts: LabelFonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.Courier),
  };

  for (const label of labels) {
    const png = await bwipjs.toBuffer({
      bcid: "code128",
      text: label.value,
      // Render at 6px per module so bar edges stay crisp when printers and
      // camera decoders resample the embedded raster.
      scale: 6,
      height: 18,
      includetext: false,
      paddingwidth: 2,
      paddingheight: 2,
    });
    const image = await pdf.embedPng(png);
    const page = pdf.addPage([LABEL_WIDTH, LABEL_HEIGHT]);
    drawLabel(page, label, image, fonts);
  }

  return pdf.save();
}
