// Server-side Code 128 label PDF rendering.
//
// Labels are printed at one of two physical card sizes chosen per product:
// 30x20mm or 40x25mm. Both layouts give the barcode nearly the full card
// width and fill the available height so the module (bar) width stays as
// large as the card allows. Store branding, the product name, price and the
// mono caption sit in the remaining space. One card is rendered per page.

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

export type BarcodeLabelSize = "30x20" | "40x25";

export const DEFAULT_BARCODE_LABEL_SIZE: BarcodeLabelSize = "40x25";

export function normalizeBarcodeLabelSize(
  value: string | null | undefined,
): BarcodeLabelSize {
  return value === "30x20" ? "30x20" : "40x25";
}

interface LabelSpec {
  widthMm: number;
  heightMm: number;
  marginX: number;
  storeIconDiameter: number;
  /** Distance from the top edge to the store icon centre. */
  storeIconCenterTop: number;
  storeNameSize: number;
  /** Baseline distance from the top edge. */
  storeNameBaseline: number;
  storeLocationSize: number;
  storeLocationBaseline: number;
  productSize: number;
  priceSize: number;
  productBaseline: number;
  /** Distance from the top edge to the top of the barcode. */
  barcodeTop: number;
  barcodeHeight: number;
  captionSize: number;
  /** Caption baseline distance from the bottom edge. */
  captionBaseline: number;
}

// Both layouts leave 1.4-1.6mm of white on either side of the bars; that
// white card edge doubles as the Code 128 quiet zone.
const LABEL_SPECS: Record<BarcodeLabelSize, LabelSpec> = {
  "30x20": {
    widthMm: 30,
    heightMm: 20,
    marginX: 1.4,
    storeIconDiameter: 2.4,
    storeIconCenterTop: 2,
    storeNameSize: 4,
    storeNameBaseline: 2.3,
    storeLocationSize: 2.8,
    storeLocationBaseline: 3.7,
    productSize: 4,
    priceSize: 4.4,
    productBaseline: 5.6,
    barcodeTop: 6.8,
    barcodeHeight: 10,
    captionSize: 3,
    captionBaseline: 1.15,
  },
  "40x25": {
    widthMm: 40,
    heightMm: 25,
    marginX: 1.6,
    storeIconDiameter: 3.2,
    storeIconCenterTop: 2.5,
    storeNameSize: 5,
    storeNameBaseline: 2.8,
    storeLocationSize: 3.4,
    storeLocationBaseline: 4.5,
    productSize: 4.8,
    priceSize: 5.2,
    productBaseline: 7,
    barcodeTop: 8.4,
    barcodeHeight: 13,
    captionSize: 3.8,
    captionBaseline: 1.4,
  },
};

const BRAND_GREEN = rgb(0.298, 0.686, 0.314); // #4CAF50
const INK = rgb(0.11, 0.11, 0.12); // #1c1c1e
const MUTED = rgb(0.61, 0.64, 0.69); // #9ca3af
const HAIRLINE = rgb(0.88, 0.89, 0.9);
const STORE_DISC = rgb(0.93, 0.976, 0.933);

// The store photo is squared and circle-masked to a small PNG before it is
// embedded, so the PDF stays small and every supported upload format (JPG,
// PNG, WebP, GIF) renders as a true circle.
const STORE_IMAGE_PX = 96;
const STORE_IMAGE_MASK = `<svg xmlns="http://www.w3.org/2000/svg" width="${STORE_IMAGE_PX}" height="${STORE_IMAGE_PX}"><circle cx="${STORE_IMAGE_PX / 2}" cy="${STORE_IMAGE_PX / 2}" r="${STORE_IMAGE_PX / 2}" fill="#ffffff"/></svg>`;

export interface BarcodeLabelData {
  value: string;
  productName?: string | null;
  priceLabel?: string | null;
  /** Store branding printed in the label header. */
  storeName?: string | null;
  storeLocation?: string | null;
  /** Raw uploaded store photo bytes (JPG, PNG, WebP or GIF). */
  storeImage?: Uint8Array | null;
  /** Printed card size; defaults to 40x25mm. */
  size?: BarcodeLabelSize;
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

/** StandardFonts only encode WinAnsi; keep store text safely printable. */
function safePdfText(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Number of Code 128 modules for a value. The bar bitmap must be generated
 * with an aspect ratio that matches the printed slot, otherwise scaling it to
 * the card width squashes the bars and destroys scanability.
 */
function barcodeModuleCount(value: string): number {
  try {
    const raw = bwipjs.raw({
      bcid: "code128",
      text: value,
      height: 1,
      includetext: false,
    });
    const entry = raw[0] as { sbs?: number[] } | undefined;
    if (entry?.sbs && entry.sbs.length > 0) {
      return entry.sbs.reduce((total, run) => total + run, 0);
    }
  } catch {
    // Fall through to the conservative estimate below.
  }
  // Code 128: 11 modules per character plus start/check/stop overhead.
  return value.length * 11 + 36;
}

/**
 * Downscale the uploaded store photo and mask it to a circle. Sharp handles
 * every format the upload route accepts, including WebP and GIF; if it cannot
 * decode the image the label falls back to a green disc with the store
 * initial.
 */
async function embedCircularStoreImage(
  pdf: PDFDocument,
  bytes: Uint8Array,
): Promise<PDFImage | null> {
  try {
    const { default: sharp } = await import("sharp");
    const png = await sharp(Buffer.from(bytes))
      .resize(STORE_IMAGE_PX, STORE_IMAGE_PX, {
        fit: "cover",
        position: "centre",
      })
      .composite([
        { input: Buffer.from(STORE_IMAGE_MASK), blend: "dest-in" },
      ])
      .png()
      .toBuffer();
    return await pdf.embedPng(png);
  } catch {
    return null;
  }
}

function drawStoreRow(
  page: PDFPage,
  label: BarcodeLabelData,
  spec: LabelSpec,
  storeImage: PDFImage | null,
  fonts: LabelFonts,
) {
  const storeName = safePdfText(label.storeName);
  const storeLocation = safePdfText(label.storeLocation);
  if (!storeName && !storeLocation && !storeImage) return;

  const pageWidth = page.getWidth();
  const pageHeight = page.getHeight();
  const diameter = mm(spec.storeIconDiameter);
  const radius = diameter / 2;
  const centerX = mm(spec.marginX) + radius;
  const centerY = pageHeight - mm(spec.storeIconCenterTop);

  // Soft disc: the image backdrop, and the fallback when decoding fails.
  page.drawCircle({
    x: centerX,
    y: centerY,
    size: radius,
    color: STORE_DISC,
  });

  if (storeImage) {
    page.drawImage(storeImage, {
      x: centerX - radius,
      y: centerY - radius,
      width: diameter,
      height: diameter,
    });
  } else if (storeName) {
    const initial = storeName.charAt(0).toUpperCase();
    const size = diameter * 0.5;
    const width = fonts.bold.widthOfTextAtSize(initial, size);
    page.drawText(initial, {
      x: centerX - width / 2,
      y: centerY - size * 0.35,
      size,
      font: fonts.bold,
      color: BRAND_GREEN,
    });
  }

  page.drawCircle({
    x: centerX,
    y: centerY,
    size: radius,
    borderColor: HAIRLINE,
    borderWidth: 0.5,
  });

  const textX = centerX + radius + mm(0.8);
  const textMaxWidth = pageWidth - mm(spec.marginX) - textX;

  if (storeName) {
    page.drawText(
      fitText(storeName, fonts.bold, spec.storeNameSize, textMaxWidth),
      {
        x: textX,
        y: pageHeight - mm(spec.storeNameBaseline),
        size: spec.storeNameSize,
        font: fonts.bold,
        color: INK,
      },
    );
  }

  if (storeLocation) {
    page.drawText(
      fitText(
        storeLocation,
        fonts.regular,
        spec.storeLocationSize,
        textMaxWidth,
      ),
      {
        x: textX,
        y: pageHeight - mm(spec.storeLocationBaseline),
        size: spec.storeLocationSize,
        font: fonts.regular,
        color: MUTED,
      },
    );
  }
}

function drawLabel(
  page: PDFPage,
  label: BarcodeLabelData,
  spec: LabelSpec,
  image: PDFImage,
  fonts: LabelFonts,
  storeImage: PDFImage | null = null,
) {
  const { bold, mono } = fonts;
  const pageWidth = page.getWidth();
  const pageHeight = page.getHeight();
  const innerLeft = mm(spec.marginX);
  const innerRight = pageWidth - mm(spec.marginX);
  const innerWidth = innerRight - innerLeft;

  // Store badge row (circle photo, name, location) in the header space.
  drawStoreRow(page, label, spec, storeImage, fonts);

  const priceLabel = label.priceLabel ?? null;
  const priceWidth = priceLabel
    ? bold.widthOfTextAtSize(priceLabel, spec.priceSize)
    : 0;
  const titleMaxWidth = innerWidth - (priceWidth > 0 ? priceWidth + mm(1.2) : 0);

  // Product and price share the first line below the store row.
  const titleY = pageHeight - mm(spec.productBaseline);

  page.drawText(
    fitText(
      label.productName ?? "Product barcode",
      bold,
      spec.productSize,
      titleMaxWidth,
    ),
    {
      x: innerLeft,
      y: titleY,
      size: spec.productSize,
      font: bold,
      color: INK,
    },
  );

  if (priceLabel) {
    page.drawText(priceLabel, {
      x: innerRight - priceWidth,
      y: titleY,
      size: spec.priceSize,
      font: bold,
      color: INK,
    });
  }

  // Barcode: use every millimetre between the card margins and fill the
  // reserved height. The bitmap is generated at exactly that bar height, so
  // the bars are not squashed by the PDF scale.
  const maxWidth = innerWidth;
  const maxHeight = mm(spec.barcodeHeight);
  const imageScale = Math.min(
    maxWidth / image.width,
    maxHeight / image.height,
  );
  const imageWidth = image.width * imageScale;
  const imageHeight = image.height * imageScale;
  page.drawImage(image, {
    x: (pageWidth - imageWidth) / 2,
    y: pageHeight - mm(spec.barcodeTop) - imageHeight,
    width: imageWidth,
    height: imageHeight,
  });

  const caption = fitText(label.value, mono, spec.captionSize, innerWidth);
  const captionWidth = mono.widthOfTextAtSize(caption, spec.captionSize);
  page.drawText(caption, {
    x: (pageWidth - captionWidth) / 2,
    y: mm(spec.captionBaseline),
    size: spec.captionSize,
    font: mono,
    color: INK,
  });
}

/** Render one label card page per barcode at the label's selected size. */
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

  // Every page in a batch normally shares one store image: process and embed
  // it once, then reuse the same PDF image object on every label page.
  const storeImageCache = new Map<Uint8Array, Promise<PDFImage | null>>();
  const storeImages = await Promise.all(
    labels.map((label) => {
      const bytes = label.storeImage;
      if (!bytes || bytes.length === 0) return Promise.resolve(null);
      let pending = storeImageCache.get(bytes);
      if (!pending) {
        pending = embedCircularStoreImage(pdf, bytes);
        storeImageCache.set(bytes, pending);
      }
      return pending;
    }),
  );

  for (let index = 0; index < labels.length; index++) {
    const label = labels[index];
    const spec =
      LABEL_SPECS[normalizeBarcodeLabelSize(label.size)];
    const modules = barcodeModuleCount(label.value);
    const barcodeWidthMm = spec.widthMm - spec.marginX * 2;
    // bwip-js `height` is the bar height of the generated bitmap in
    // millimetres at 72dpi. Choose it so the bitmap's aspect ratio matches
    // the printed barcode slot exactly; the PDF then scales width and height
    // together without distorting the bars.
    const rawBarHeightMm =
      (modules * spec.barcodeHeight) / (barcodeWidthMm * MM);
    const png = await bwipjs.toBuffer({
      bcid: "code128",
      text: label.value,
      // Render at 6px per module; the PDF then scales the bitmap down to the
      // physical card width, keeping bar edges crisp at 300-600dpi.
      scale: 6,
      height: Math.max(1, rawBarHeightMm),
      includetext: false,
      paddingwidth: 0,
      paddingheight: 0,
      backgroundcolor: "FFFFFF",
      barcolor: "000000",
    });
    const image = await pdf.embedPng(png);
    const page = pdf.addPage([
      mm(spec.widthMm),
      mm(spec.heightMm),
    ]);
    drawLabel(page, label, spec, image, fonts, storeImages[index]);
  }

  return pdf.save();
}
