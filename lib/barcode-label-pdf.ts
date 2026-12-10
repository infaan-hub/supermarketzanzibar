// Server-side Code 128 label PDF rendering.
//
// Each label is a 100mm x 62mm premium card (white stock, brand-green accent)
// carrying the store badge (circular photo, name and location), the product
// name, price, barcode image and mono caption. Both barcode PDF routes render
// one card page per barcode, matching the original per-label card layout.
// Card geometry, barcode width/height and placement are fixed: the store row
// only uses the header space, and the product/price type is smaller so nothing
// moves or resizes below it.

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
const STORE_DISC = rgb(0.93, 0.976, 0.933);

// Store badge geometry and type sizes (header row, above the product line).
const STORE_ICON_RADIUS = mm(2.2);
const STORE_ICON_CENTER_Y = mm(9.6); // from the top edge
const STORE_NAME_SIZE = 6.5;
const STORE_LOCATION_SIZE = 5.5;

// Product line type was 11pt; reduced to 9pt to make room for the store row.
const PRODUCT_NAME_SIZE = 9;
const PRICE_SIZE = 9;

// Product/price line (from the top edge), below the badge.
const PRODUCT_LINE_Y = mm(15.4);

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
  storeImage: PDFImage | null,
  fonts: LabelFonts,
) {
  const storeName = safePdfText(label.storeName);
  const storeLocation = safePdfText(label.storeLocation);
  if (!storeName && !storeLocation && !storeImage) return;

  const pageWidth = page.getWidth();
  const pageHeight = page.getHeight();
  const radius = STORE_ICON_RADIUS;
  const centerX = mm(8) + radius;
  const centerY = pageHeight - STORE_ICON_CENTER_Y;

  // Soft disc: the image backdrop, and the fallback when decoding fails.
  page.drawCircle({
    x: centerX,
    y: centerY,
    size: radius,
    color: STORE_DISC,
  });

  if (storeImage) {
    const diameter = radius * 2;
    const scale = Math.max(
      diameter / storeImage.width,
      diameter / storeImage.height,
    );
    const width = storeImage.width * scale;
    const height = storeImage.height * scale;
    page.drawImage(storeImage, {
      x: centerX - width / 2,
      y: centerY - height / 2,
      width,
      height,
    });
  } else if (storeName) {
    const initial = storeName.charAt(0).toUpperCase();
    const size = 5.5;
    const width = fonts.bold.widthOfTextAtSize(initial, size);
    page.drawText(initial, {
      x: centerX - width / 2,
      y: centerY - mm(0.7),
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
    borderWidth: 0.7,
  });

  const textX = centerX + radius + mm(1.4);
  const textMaxWidth = pageWidth - mm(8) - textX;

  if (storeName) {
    page.drawText(
      fitText(storeName, fonts.bold, STORE_NAME_SIZE, textMaxWidth),
      {
        x: textX,
        y: pageHeight - mm(9.2),
        size: STORE_NAME_SIZE,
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
        STORE_LOCATION_SIZE,
        textMaxWidth,
      ),
      {
        x: textX,
        y: pageHeight - mm(11.5),
        size: STORE_LOCATION_SIZE,
        font: fonts.regular,
        color: MUTED,
      },
    );
  }
}

function drawLabel(
  page: PDFPage,
  label: BarcodeLabelData,
  image: PDFImage,
  fonts: LabelFonts,
  storeImage: PDFImage | null = null,
) {
  const { bold, mono } = fonts;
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

  // Store badge row (circle photo, name, location) in the header space.
  drawStoreRow(page, label, storeImage, fonts);

  const innerLeft = mm(8);
  const innerRight = pageWidth - mm(8);
  const innerWidth = innerRight - innerLeft;
  const priceLabel = label.priceLabel ?? null;
  const priceWidth = priceLabel
    ? bold.widthOfTextAtSize(priceLabel, PRICE_SIZE)
    : 0;
  const titleMaxWidth = innerWidth - (priceWidth > 0 ? priceWidth + mm(4) : 0);

  // Product and price share the first line.
  const titleY = pageHeight - PRODUCT_LINE_Y;

  page.drawText(
    fitText(
      label.productName ?? "Product barcode",
      bold,
      PRODUCT_NAME_SIZE,
      titleMaxWidth,
    ),
    {
      x: innerLeft,
      y: titleY,
      size: PRODUCT_NAME_SIZE,
      font: bold,
      color: INK,
    },
  );

  if (priceLabel) {
    page.drawText(priceLabel, {
      x: innerRight - priceWidth,
      y: titleY,
      size: PRICE_SIZE,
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
    drawLabel(page, label, image, fonts, storeImages[index]);
  }

  return pdf.save();
}
