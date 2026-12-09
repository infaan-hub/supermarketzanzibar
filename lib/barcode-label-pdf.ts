// Server-side Code 128 label PDF rendering.
//
// Each label is a premium card (white stock, brand-green accent) carrying the
// product name, category, price, barcode image and mono caption.
// Single-label downloads stay one 100x62mm page per label for label printers;
// product-wide downloads use a 32-up A4 sheet: 4 columns x 8 rows of
// 49 x 34.4mm small cards, styled after the 100x62mm single label.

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

// Single-label page geometry (label-printer format).
const LABEL_WIDTH = mm(100);
const LABEL_HEIGHT = mm(62);

// A4 sheet geometry: 32-up small-card grid, portrait 4 columns x 8 rows.
const A4_WIDTH = mm(210);
const A4_HEIGHT = mm(297);
const SHEET_COLUMNS = 4;
const SHEET_ROWS = 8;
const SHEET_PER_PAGE = SHEET_COLUMNS * SHEET_ROWS;
const SHEET_MARGIN_X = mm(4);
const SHEET_MARGIN_Y = mm(4);
const SHEET_GAP_X = mm(2);
const SHEET_GAP_Y = mm(2);
const SHEET_LABEL_WIDTH =
  (A4_WIDTH - SHEET_MARGIN_X * 2 - SHEET_GAP_X * (SHEET_COLUMNS - 1)) /
  SHEET_COLUMNS; // ~49mm
const SHEET_LABEL_HEIGHT =
  (A4_HEIGHT - SHEET_MARGIN_Y * 2 - SHEET_GAP_Y * (SHEET_ROWS - 1)) /
  SHEET_ROWS; // ~34.4mm
const SHEET_COLUMN_PITCH = SHEET_LABEL_WIDTH + SHEET_GAP_X;
const SHEET_ROW_PITCH = SHEET_LABEL_HEIGHT + SHEET_GAP_Y;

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
  originX: number,
  originY: number,
  width: number,
  height: number,
  logoImage?: PDFImage,
) {
  const { regular, bold, mono } = fonts;
  const top = originY + height;

  // Premium card: white stock, hairline frame and a brand-green accent bar.
  page.drawRectangle({
    x: originX + mm(4),
    y: originY + mm(4),
    width: width - mm(8),
    height: height - mm(8),
    color: rgb(1, 1, 1),
    borderColor: HAIRLINE,
    borderWidth: 0.8,
  });
  page.drawRectangle({
    x: originX + mm(4),
    y: top - mm(7),
    width: width - mm(8),
    height: mm(1.2),
    color: BRAND_GREEN,
  });

  const innerLeft = originX + mm(8);
  const innerRight = originX + width - mm(8);
  const innerWidth = innerRight - innerLeft;
  const priceLabel = label.priceLabel ?? null;
  const priceWidth = priceLabel
    ? bold.widthOfTextAtSize(priceLabel, 11)
    : 0;
  const titleMaxWidth = innerWidth - (priceWidth > 0 ? priceWidth + mm(6) : 0);

  const supermarket = label.supermarket ?? null;
  const hasSupermarket = Boolean(supermarket?.name);
  const titleY = top - mm(hasSupermarket ? 19 : 13);
  const categoryY = top - mm(hasSupermarket ? 23 : 17.5);

  if (hasSupermarket && supermarket) {
    const textX = innerLeft + (logoImage ? mm(8) : 0);
    if (logoImage) {
      page.drawImage(logoImage, {
        x: innerLeft,
        y: top - mm(15),
        width: mm(6),
        height: mm(6),
      });
    }
    page.drawText(
      fitText(supermarket.name, bold, 7.5, innerRight - textX),
      {
        x: textX,
        y: top - mm(11.5),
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
        y: top - mm(15),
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

  // The barcode spans nearly the whole label width (frame inset is 4mm per
  // side) so its modules stay as wide as possible for camera scanners.
  const maxWidth = width - mm(10);
  const maxHeight = mm(hasSupermarket ? 21 : 26);
  const imageScale = Math.min(
    maxWidth / image.width,
    maxHeight / image.height,
  );
  const imageWidth = image.width * imageScale;
  const imageHeight = image.height * imageScale;
  page.drawImage(image, {
    x: originX + (width - imageWidth) / 2,
    y: originY + mm(11),
    width: imageWidth,
    height: imageHeight,
  });

  const caption = fitText(label.value, mono, 7.5, innerWidth);
  const captionWidth = mono.widthOfTextAtSize(caption, 7.5);
  page.drawText(caption, {
    x: originX + (width - captionWidth) / 2,
    y: originY + mm(6.8),
    size: 7.5,
    font: mono,
    color: INK,
  });
}

/**
 * Small 49 x 34.4mm card used on the 32-up A4 sheet, miniaturised from the
 * 100 x 62mm single label: supermarket line with inline location/phone,
 * product + price, category, then a tall standard-proportion barcode and
 * the black mono caption.
 */
function drawCompactLabel(
  page: PDFPage,
  label: BarcodeLabelData,
  image: PDFImage,
  fonts: LabelFonts,
  originX: number,
  originY: number,
  width: number,
  height: number,
  logoImage?: PDFImage,
) {
  const { regular, bold, mono } = fonts;
  const top = originY + height;

  // White card with a hairline cut line and a slim brand-green accent.
  page.drawRectangle({
    x: originX + mm(0.6),
    y: originY + mm(0.6),
    width: width - mm(1.2),
    height: height - mm(1.2),
    color: rgb(1, 1, 1),
    borderColor: HAIRLINE,
    borderWidth: 0.6,
  });
  page.drawRectangle({
    x: originX + mm(0.6),
    y: top - mm(1.4),
    width: width - mm(1.2),
    height: mm(0.8),
    color: BRAND_GREEN,
  });

  const innerLeft = originX + mm(1.8);
  const innerRight = originX + width - mm(1.8);
  const innerWidth = innerRight - innerLeft;

  const supermarket = label.supermarket ?? null;
  const hasSupermarket = Boolean(supermarket?.name);

  let productBaseline = top - mm(5.4);
  let categoryBaseline = top - mm(9.6);

  if (hasSupermarket && supermarket) {
    let textX = innerLeft;
    if (logoImage) {
      const logoSize = mm(3);
      page.drawImage(logoImage, {
        x: innerLeft,
        y: top - mm(5.4),
        width: logoSize,
        height: logoSize,
      });
      textX += logoSize + mm(1);
    }
    const brandBaseline = top - mm(4.1);
    const nameText = fitText(supermarket.name, bold, 6, innerRight - textX);
    page.drawText(nameText, {
      x: textX,
      y: brandBaseline,
      size: 6,
      font: bold,
      color: INK,
    });
    const sub = [supermarket.location, supermarket.phone]
      .filter(Boolean)
      .join(" · ");
    if (sub) {
      const subX = textX + bold.widthOfTextAtSize(nameText, 6) + mm(1.2);
      page.drawText(fitText(sub, regular, 4.5, innerRight - subX), {
        x: subX,
        y: brandBaseline,
        size: 4.5,
        font: regular,
        color: MUTED,
      });
    }
    productBaseline = top - mm(8.6);
    categoryBaseline = top - mm(11.8);
  }

  const priceLabel = label.priceLabel ?? null;
  const priceWidth = priceLabel
    ? bold.widthOfTextAtSize(priceLabel, 8)
    : 0;
  const priceReserve = priceWidth > 0 ? priceWidth + mm(2.5) : 0;

  const productText = fitText(
    label.productName ?? "Product barcode",
    bold,
    7.5,
    innerWidth - priceReserve,
  );
  page.drawText(productText, {
    x: innerLeft,
    y: productBaseline,
    size: 7.5,
    font: bold,
    color: INK,
  });

  if (priceLabel) {
    page.drawText(priceLabel, {
      x: innerRight - priceWidth,
      y: productBaseline,
      size: 8,
      font: bold,
      color: INK,
    });
  }

  if (label.categoryName) {
    page.drawText(
      fitText(label.categoryName, regular, 5, innerWidth),
      {
        x: innerLeft,
        y: categoryBaseline,
        size: 5,
        font: regular,
        color: MUTED,
      },
    );
  }

  // Tall bars, like the single label, so scanners pick up plenty of scan
  // lines; stretch the barcode to the card width so its modules stay wide
  // enough for a phone camera at close range.
  const barcodeBottom = originY + mm(5);
  const maxHeight = mm(hasSupermarket ? 14.5 : 16);
  const imageScale = Math.min(
    innerWidth / image.width,
    maxHeight / image.height,
  );
  const imageWidth = image.width * imageScale;
  const imageHeight = image.height * imageScale;
  page.drawImage(image, {
    x: originX + (width - imageWidth) / 2,
    y: barcodeBottom,
    width: imageWidth,
    height: imageHeight,
  });

  const caption = fitText(label.value, mono, 5.2, innerWidth);
  const captionWidth = mono.widthOfTextAtSize(caption, 5.2);
  page.drawText(caption, {
    x: originX + (width - captionWidth) / 2,
    y: originY + mm(2.2),
    size: 5.2,
    font: mono,
    color: INK,
  });
}

async function embedBarcodeImage(
  pdf: PDFDocument,
  value: string,
  barHeight = 18,
): Promise<PDFImage> {
  const png = await bwipjs.toBuffer({
    bcid: "code128",
    text: value,
    // Render at 6px per module (not 3) so the embedded raster stays crisp
    // when printers/camera decoders resample it; at 3px per module the
    // resampled bar edges jitter enough to defeat ZXing-based scanners.
    scale: 6,
    // Bar height in the source image sets its aspect ratio. The single
    // label uses tall bars like the original 100x62mm card; the small sheet
    // cards use a slightly shorter bar so the barcode still fills the card
    // width while leaving room for text and the caption.
    height: barHeight,
    includetext: false,
    paddingwidth: 2,
    paddingheight: 2,
  });
  return pdf.embedPng(png);
}

async function embedSupermarketLogo(
  pdf: PDFDocument,
  label: BarcodeLabelData,
): Promise<PDFImage | undefined> {
  const logoData = label.supermarket?.logoData;
  if (!logoData || logoData.length === 0) return undefined;
  try {
    const contentType = label.supermarket?.logoContentType ?? "";
    if (contentType.includes("png")) {
      return await pdf.embedPng(logoData);
    }
    if (contentType.includes("jpeg") || contentType.includes("jpg")) {
      return await pdf.embedJpg(logoData);
    }
  } catch {
    // A failed logo embed falls back to the text-only brand header.
  }
  return undefined;
}

async function createLabelDocument(labels: BarcodeLabelData[]) {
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

  return { pdf, fonts };
}

/** Render one 100x62mm label page per barcode (label-printer format). */
export async function renderBarcodeLabelsPdf(
  labels: BarcodeLabelData[],
): Promise<Uint8Array> {
  const { pdf, fonts } = await createLabelDocument(labels);

  for (const label of labels) {
    const image = await embedBarcodeImage(pdf, label.value, 18);
    const logoImage = await embedSupermarketLogo(pdf, label);
    const page = pdf.addPage([LABEL_WIDTH, LABEL_HEIGHT]);
    drawLabel(
      page,
      label,
      image,
      fonts,
      0,
      0,
      LABEL_WIDTH,
      LABEL_HEIGHT,
      logoImage,
    );
  }

  return pdf.save();
}

/**
 * Render 32-up A4 label sheets: 4 columns x 8 rows of 49 x 34.4mm small
 * cards, for printing a product's whole label run on A4 stock and cutting
 * the cards out.
 */
export async function renderBarcodeLabelSheetPdf(
  labels: BarcodeLabelData[],
): Promise<Uint8Array> {
  const { pdf, fonts } = await createLabelDocument(labels);

  for (let start = 0; start < labels.length; start += SHEET_PER_PAGE) {
    const page = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    const chunk = labels.slice(start, start + SHEET_PER_PAGE);

    for (let slot = 0; slot < chunk.length; slot += 1) {
      const label = chunk[slot];
      const column = slot % SHEET_COLUMNS;
      const row = Math.floor(slot / SHEET_COLUMNS);
      const x = SHEET_MARGIN_X + column * SHEET_COLUMN_PITCH;
      const y = SHEET_MARGIN_Y + (SHEET_ROWS - 1 - row) * SHEET_ROW_PITCH;
      const image = await embedBarcodeImage(pdf, label.value, 24);
      const logoImage = await embedSupermarketLogo(pdf, label);
      drawCompactLabel(
        page,
        label,
        image,
        fonts,
        x,
        y,
        SHEET_LABEL_WIDTH,
        SHEET_LABEL_HEIGHT,
        logoImage,
      );
    }
  }

  return pdf.save();
}
