// Premium stock movement PDF ledger.
//
// A white A4-landscape report with Marketplace Zanzibar branding, the store's
// photo/name/phone/location, a summary band (stock in/out, sales profit,
// discounts, stock on hand) and a paginated movement table showing product,
// IN/OUT, quantity, cost, profit, discount, current stock and reference/staff.
//
// Generated in the browser via pdf-lib (dynamically imported by the ledger
// page) so the export uses exactly the rows the user has filtered.

import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import type { StockMovementRow } from "@/types/api";
import { BUSINESS_TIME_ZONE } from "@/lib/timezone";

const PAGE_WIDTH = 841.89; // A4 landscape, pt
const PAGE_HEIGHT = 595.28;
const MARGIN = 36;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const CONTENT_RIGHT = MARGIN + CONTENT_WIDTH;
const BOTTOM_LIMIT = 48;
const TOTAL_ROW_HEIGHT = 26;
const TABLE_HEADER_HEIGHT = 18;

const GREEN = rgb(0.298, 0.686, 0.314); // #4CAF50
const GREEN_DARK = rgb(0.176, 0.49, 0.196); // #2D7D32
const INK = rgb(0.067, 0.067, 0.075); // #111113
const MUTED = rgb(0.42, 0.447, 0.502); // #6B7280
const HAIRLINE = rgb(0.898, 0.906, 0.922);
const TINT = rgb(0.965, 0.984, 0.961);
const PALE_GREEN = rgb(0.929, 0.976, 0.925);
const WHITE = rgb(1, 1, 1);

// Table columns (absolute x, pt). The reference column takes the remainder.
const COL = {
  date: { x: MARGIN, width: 66 },
  product: { x: MARGIN + 66, width: 200 },
  type: { x: MARGIN + 266, width: 38 },
  qty: { x: MARGIN + 304, width: 40 },
  cost: { x: MARGIN + 344, width: 64 },
  profit: { x: MARGIN + 408, width: 64 },
  discount: { x: MARGIN + 472, width: 64 },
  stock: { x: MARGIN + 536, width: 44 },
  reference: { x: MARGIN + 580, width: CONTENT_WIDTH - 580 },
} as const;

const CELL_PAD = 6;

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: BUSINESS_TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
});
const TIME_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: BUSINESS_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const GENERATED_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: BUSINESS_TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export interface StockMovementsPdfStore {
  name: string;
  location?: string | null;
  phone?: string | null;
  /** Store photo already converted to PNG (pdf-lib cannot embed WebP). */
  imagePng?: Uint8Array | null;
}

export interface StockMovementsPdfInput {
  movements: StockMovementRow[];
  /** Total matching rows before the client export cap (for the note). */
  movementsTotal?: number;
  store?: StockMovementsPdfStore | null;
  /** Short filter descriptions, e.g. "Type: Stock IN only". */
  filters?: string[];
  generatedAt?: Date;
  /** Marketplace logo mark, PNG bytes. */
  logoPng?: Uint8Array | null;
}

export interface StockMovementTotals {
  movementCount: number;
  productCount: number;
  storeCount: number;
  totalIn: number;
  totalOut: number;
  netChange: number;
  costIn: number;
  costOut: number;
  totalCost: number;
  saleProfit: number;
  discount: number;
  stockOnHand: number;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
}

interface RenderContext {
  fonts: Fonts;
  logo?: PDFImage;
  storeImage?: PDFImage;
  store: StockMovementsPdfStore | null;
  filters: string[];
  totals: StockMovementTotals;
  movementsTotal: number;
  generatedAt: Date;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function grouped(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function money(value: number): string {
  const rounded = Math.round(value);
  if (rounded < 0) {
    return `-TZS ${Math.abs(rounded).toLocaleString("en-US")}`;
  }
  return `TZS ${rounded.toLocaleString("en-US")}`;
}

function dateParts(value: string | Date): { date: string; time: string } {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return { date: "-", time: "-" };
  return {
    date: DATE_FORMAT.format(parsed),
    time: TIME_FORMAT.format(parsed),
  };
}

function generatedLabel(value: Date): string {
  return GENERATED_FORMAT.format(value);
}

/**
 * The standard PDF fonts use WinAnsi encoding. Normalize smart punctuation
 * and drop characters the font cannot encode (emoji, Arabic, CJK) so an
 * unusual product or store name can never break the export.
 */
function sanitizePdfText(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/\u2022/g, "-")
    .replace(/\u20AC/g, "EUR")
    .replace(/\u2122/g, "(TM)")
    .replace(/[^\x20-\x7E\u00A1-\u00FF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function fitText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string {
  const clean = sanitizePdfText(text);
  if (maxWidth <= 0) return "";
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  let result = clean;
  while (
    result.length > 1 &&
    font.widthOfTextAtSize(`${result}...`, size) > maxWidth
  ) {
    result = result.slice(0, -1);
  }
  return `${result}...`;
}

/** Wrap into at most `maxLines`, adding an ellipsis when content is cut. */
function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = sanitizePdfText(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];

  const lines: string[] = [];
  let line = "";
  let index = 0;

  while (index < words.length && lines.length < maxLines) {
    const word = words[index];
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
      index += 1;
      continue;
    }
    if (line) {
      lines.push(line);
      line = "";
      if (lines.length === maxLines) break;
    } else {
      lines.push(fitText(word, font, size, maxWidth));
      index += 1;
    }
  }

  if (line && lines.length < maxLines) lines.push(line);
  if (index < words.length && lines.length > 0) {
    lines[lines.length - 1] = fitText(
      `${lines[lines.length - 1]}...`,
      font,
      size,
      maxWidth,
    );
  }
  return lines.length > 0 ? lines : [""];
}

function drawRight(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
  right: number,
  y: number,
): void {
  page.drawText(text, {
    x: right - font.widthOfTextAtSize(text, size),
    y,
    size,
    font,
    color,
  });
}

function drawCentered(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
  left: number,
  width: number,
  y: number,
): void {
  page.drawText(text, {
    x: left + (width - font.widthOfTextAtSize(text, size)) / 2,
    y,
    size,
    font,
    color,
  });
}

/** Per-row cost/quantity aggregation plus the stock on hand across products. */
export function summarizeStockMovements(
  movements: StockMovementRow[],
): StockMovementTotals {
  let totalIn = 0;
  let totalOut = 0;
  let costIn = 0;
  let costOut = 0;
  let saleProfit = 0;
  let discount = 0;

  const stockByProduct = new Map<string, number>();
  const stores = new Set<string>();

  for (const movement of movements) {
    const cost =
      typeof movement.cost === "number" && Number.isFinite(movement.cost)
        ? movement.cost
        : (movement.unitCost ?? 0) * movement.quantity;

    if (movement.movementType === "IN") {
      totalIn += movement.quantity;
      costIn += cost;
    } else {
      totalOut += movement.quantity;
      costOut += cost;
    }

    if (typeof movement.profit === "number") saleProfit += movement.profit;
    if (typeof movement.discount === "number") discount += movement.discount;

    stockByProduct.set(movement.productId, movement.stock ?? 0);
    if (movement.supermarketName) stores.add(movement.supermarketName);
  }

  const stockOnHand = Array.from(stockByProduct.values()).reduce(
    (sum, quantity) => sum + quantity,
    0,
  );

  return {
    movementCount: movements.length,
    productCount: stockByProduct.size,
    storeCount: stores.size,
    totalIn,
    totalOut,
    netChange: totalIn - totalOut,
    costIn: roundMoney(costIn),
    costOut: roundMoney(costOut),
    totalCost: roundMoney(costIn + costOut),
    saleProfit: roundMoney(saleProfit),
    discount: roundMoney(discount),
    stockOnHand,
  };
}

function drawTableHeader(page: PDFPage, fonts: Fonts, top: number): void {
  const bottom = top - TABLE_HEADER_HEIGHT;
  page.drawRectangle({
    x: MARGIN,
    y: bottom,
    width: CONTENT_WIDTH,
    height: TABLE_HEADER_HEIGHT,
    color: GREEN_DARK,
  });

  const baseline = bottom + 6.4;
  const size = 6.4;
  const { bold } = fonts;
  const numericRight = (column: { x: number; width: number }) =>
    column.x + column.width - CELL_PAD;

  page.drawText("DATE", {
    x: COL.date.x + CELL_PAD,
    y: baseline,
    size,
    font: bold,
    color: WHITE,
  });
  page.drawText("PRODUCT", {
    x: COL.product.x + CELL_PAD,
    y: baseline,
    size,
    font: bold,
    color: WHITE,
  });
  drawCentered(
    page,
    "TYPE",
    bold,
    size,
    WHITE,
    COL.type.x,
    COL.type.width,
    baseline,
  );
  drawRight(page, "QTY", bold, size, WHITE, numericRight(COL.qty), baseline);
  drawRight(
    page,
    "COST (TZS)",
    bold,
    size,
    WHITE,
    numericRight(COL.cost),
    baseline,
  );
  drawRight(
    page,
    "PROFIT (TZS)",
    bold,
    size,
    WHITE,
    numericRight(COL.profit),
    baseline,
  );
  drawRight(
    page,
    "DISCOUNT (TZS)",
    bold,
    size,
    WHITE,
    numericRight(COL.discount),
    baseline,
  );
  drawRight(
    page,
    "STOCK",
    bold,
    size,
    WHITE,
    numericRight(COL.stock),
    baseline,
  );
  page.drawText("REFERENCE / STAFF", {
    x: COL.reference.x + CELL_PAD,
    y: baseline,
    size,
    font: bold,
    color: WHITE,
  });
}

function drawStoreCard(
  page: PDFPage,
  ctx: RenderContext,
  cardTop: number,
): void {
  const cardHeight = 64;
  const cardBottom = cardTop - cardHeight;

  page.drawRectangle({
    x: MARGIN,
    y: cardBottom,
    width: CONTENT_WIDTH,
    height: cardHeight,
    color: WHITE,
    borderColor: HAIRLINE,
    borderWidth: 0.8,
  });
  page.drawRectangle({
    x: MARGIN,
    y: cardBottom,
    width: 3,
    height: cardHeight,
    color: GREEN,
  });

  const imageSize = 48;
  const imageX = MARGIN + 12;
  const imageY = cardBottom + 8;
  page.drawRectangle({
    x: imageX,
    y: imageY,
    width: imageSize,
    height: imageSize,
    color: PALE_GREEN,
    borderColor: GREEN,
    borderWidth: 0.8,
  });

  if (ctx.storeImage) {
    const scale = Math.min(
      imageSize / ctx.storeImage.width,
      imageSize / ctx.storeImage.height,
    );
    const width = ctx.storeImage.width * scale;
    const height = ctx.storeImage.height * scale;
    page.drawImage(ctx.storeImage, {
      x: imageX + (imageSize - width) / 2,
      y: imageY + (imageSize - height) / 2,
      width,
      height,
    });
  } else if (ctx.logo) {
    const scale = Math.min(
      (imageSize - 12) / ctx.logo.width,
      (imageSize - 12) / ctx.logo.height,
    );
    const width = ctx.logo.width * scale;
    const height = ctx.logo.height * scale;
    page.drawImage(ctx.logo, {
      x: imageX + (imageSize - width) / 2,
      y: imageY + (imageSize - height) / 2,
      width,
      height,
    });
  } else {
    page.drawRectangle({
      x: imageX,
      y: imageY,
      width: imageSize,
      height: imageSize,
      color: GREEN,
    });
    const initial =
      sanitizePdfText(ctx.store?.name ?? "M").charAt(0).toUpperCase() || "M";
    const tw = ctx.fonts.bold.widthOfTextAtSize(initial, 22);
    page.drawText(initial, {
      x: imageX + (imageSize - tw) / 2,
      y: imageY + 14,
      size: 22,
      font: ctx.fonts.bold,
      color: WHITE,
    });
  }

  const textX = imageX + imageSize + 12;
  const scopeX = CONTENT_RIGHT - 244;
  const textWidth = Math.max(120, scopeX - textX - 16);
  const displayName = ctx.store
    ? sanitizePdfText(ctx.store.name) || "Store"
    : "All stores";

  page.drawText("STORE", {
    x: textX,
    y: cardTop - 13,
    size: 6,
    font: ctx.fonts.bold,
    color: GREEN_DARK,
  });
  page.drawText(
    fitText(displayName, ctx.fonts.bold, 13, textWidth),
    {
      x: textX,
      y: cardTop - 29,
      size: 13,
      font: ctx.fonts.bold,
      color: INK,
    },
  );

  if (ctx.store) {
    page.drawText(
      fitText(
        `Location: ${ctx.store.location?.trim() || "Not set"}`,
        ctx.fonts.regular,
        7.2,
        textWidth,
      ),
      {
        x: textX,
        y: cardTop - 43,
        size: 7.2,
        font: ctx.fonts.regular,
        color: MUTED,
      },
    );
    page.drawText(
      fitText(
        `Phone: ${ctx.store.phone?.trim() || "Not set"}`,
        ctx.fonts.regular,
        7.2,
        textWidth,
      ),
      {
        x: textX,
        y: cardTop - 54,
        size: 7.2,
        font: ctx.fonts.regular,
        color: MUTED,
      },
    );
  } else {
    page.drawText(
      fitText(
        `Marketplace Zanzibar - ${ctx.totals.storeCount} store${
          ctx.totals.storeCount === 1 ? "" : "s"
        } in this export`,
        ctx.fonts.regular,
        7.2,
        textWidth,
      ),
      {
        x: textX,
        y: cardTop - 43,
        size: 7.2,
        font: ctx.fonts.regular,
        color: MUTED,
      },
    );
    page.drawText(
      fitText(
        `${grouped(ctx.totals.productCount)} products - ${grouped(
          ctx.totals.movementCount,
        )} movements in this export`,
        ctx.fonts.regular,
        7.2,
        textWidth,
      ),
      {
        x: textX,
        y: cardTop - 54,
        size: 7.2,
        font: ctx.fonts.regular,
        color: MUTED,
      },
    );
  }

  page.drawText("REPORT SCOPE", {
    x: scopeX,
    y: cardTop - 13,
    size: 6,
    font: ctx.fonts.bold,
    color: GREEN_DARK,
  });

  const scopeLines = [
    `Scope: ${ctx.store ? "Single store" : "All stores"}`,
    ...ctx.filters,
  ].slice(0, 4);
  scopeLines.forEach((line, index) => {
    page.drawText(
      fitText(line, ctx.fonts.regular, 6.4, CONTENT_RIGHT - scopeX),
      {
        x: scopeX,
        y: cardTop - 25 - index * 11,
        size: 6.4,
        font: ctx.fonts.regular,
        color: index === 0 ? INK : MUTED,
      },
    );
  });
}

function drawSummaryCards(
  page: PDFPage,
  ctx: RenderContext,
  summaryTop: number,
): void {
  const height = 52;
  const gap = 9;
  const width = (CONTENT_WIDTH - gap * 3) / 4;
  const { totals } = ctx;
  const netPrefix = totals.netChange >= 0 ? "+" : "-";

  const cards = [
    {
      label: "STOCK IN",
      value: `+${grouped(totals.totalIn)} units`,
      sub: `Cost ${money(totals.costIn)}`,
      fill: WHITE,
      valueColor: GREEN_DARK,
    },
    {
      label: "STOCK OUT",
      value: `-${grouped(totals.totalOut)} units`,
      sub: `Cost ${money(totals.costOut)}`,
      fill: WHITE,
      valueColor: INK,
    },
    {
      label: "SALES PROFIT",
      value: money(totals.saleProfit),
      sub: `Discount ${money(totals.discount)}`,
      fill: PALE_GREEN,
      valueColor: totals.saleProfit >= 0 ? GREEN_DARK : INK,
    },
    {
      label: "STOCK ON HAND",
      value: `${grouped(totals.stockOnHand)} units`,
      sub: `${grouped(totals.productCount)} products - Net ${netPrefix}${grouped(
        Math.abs(totals.netChange),
      )}`,
      fill: WHITE,
      valueColor: INK,
    },
  ];

  cards.forEach((card, index) => {
    const x = MARGIN + index * (width + gap);
    const y = summaryTop - height;
    page.drawRectangle({
      x,
      y,
      width,
      height,
      color: card.fill,
      borderColor: HAIRLINE,
      borderWidth: 0.8,
    });
    page.drawRectangle({ x, y: y + height - 2.5, width, height: 2.5, color: GREEN });
    page.drawText(card.label, {
      x: x + 11,
      y: summaryTop - 14,
      size: 6,
      font: ctx.fonts.bold,
      color: MUTED,
    });

    let valueSize = 12.5;
    while (
      ctx.fonts.bold.widthOfTextAtSize(card.value, valueSize) > width - 22 &&
      valueSize > 8
    ) {
      valueSize -= 0.5;
    }
    page.drawText(card.value, {
      x: x + 11,
      y: summaryTop - 32,
      size: valueSize,
      font: ctx.fonts.bold,
      color: card.valueColor,
    });
    page.drawText(
      fitText(card.sub, ctx.fonts.regular, 6.3, width - 22),
      {
        x: x + 11,
        y: summaryTop - 43,
        size: 6.3,
        font: ctx.fonts.regular,
        color: MUTED,
      },
    );
  });
}

function drawFirstPage(page: PDFPage, ctx: RenderContext): number {
  const top = PAGE_HEIGHT;
  page.drawRectangle({
    x: 0,
    y: top - 5,
    width: PAGE_WIDTH,
    height: 5,
    color: GREEN,
  });

  let brandX = MARGIN;
  if (ctx.logo) {
    const height = 26;
    const width = Math.min(42, (ctx.logo.width / ctx.logo.height) * height);
    page.drawImage(ctx.logo, {
      x: MARGIN,
      y: top - 64,
      width,
      height,
    });
    brandX = MARGIN + width + 10;
  }

  page.drawText("MARKETPLACE", {
    x: brandX,
    y: top - 46,
    size: 15,
    font: ctx.fonts.bold,
    color: INK,
  });
  page.drawText("ZANZIBAR", {
    x: brandX,
    y: top - 62,
    size: 15,
    font: ctx.fonts.bold,
    color: GREEN_DARK,
  });

  drawRight(
    page,
    "STOCK MOVEMENT REPORT",
    ctx.fonts.bold,
    9,
    GREEN_DARK,
    CONTENT_RIGHT,
    top - 41,
  );
  drawRight(
    page,
    "Premium inventory ledger",
    ctx.fonts.regular,
    6.8,
    MUTED,
    CONTENT_RIGHT,
    top - 52,
  );
  drawRight(
    page,
    `Generated ${generatedLabel(ctx.generatedAt)} EAT`,
    ctx.fonts.regular,
    6.8,
    MUTED,
    CONTENT_RIGHT,
    top - 62,
  );

  page.drawLine({
    start: { x: MARGIN, y: top - 72 },
    end: { x: CONTENT_RIGHT, y: top - 72 },
    thickness: 0.8,
    color: GREEN,
  });

  drawStoreCard(page, ctx, top - 84);

  const summaryTop = top - 164;
  drawSummaryCards(page, ctx, summaryTop);

  const noteParts = [
    "Profit = sale line revenue - product cost - allocated sale discount; stock = current on-hand quantity.",
  ];
  if (ctx.movementsTotal > ctx.totals.movementCount) {
    noteParts.push(
      `Showing the first ${grouped(ctx.totals.movementCount)} of ${grouped(
        ctx.movementsTotal,
      )} matching movements.`,
    );
  }
  page.drawText(
    fitText(noteParts.join(" "), ctx.fonts.regular, 6.2, CONTENT_WIDTH),
    {
      x: MARGIN,
      y: summaryTop - 62,
      size: 6.2,
      font: ctx.fonts.regular,
      color: MUTED,
    },
  );

  const tableHeaderTop = summaryTop - 74;
  drawTableHeader(page, ctx.fonts, tableHeaderTop);
  return tableHeaderTop - TABLE_HEADER_HEIGHT;
}

function drawContinuationHeader(page: PDFPage, ctx: RenderContext): number {
  const top = PAGE_HEIGHT;
  page.drawRectangle({
    x: 0,
    y: top - 4,
    width: PAGE_WIDTH,
    height: 4,
    color: GREEN,
  });

  let brandX = MARGIN;
  if (ctx.logo) {
    const height = 16;
    const width = Math.min(26, (ctx.logo.width / ctx.logo.height) * height);
    page.drawImage(ctx.logo, {
      x: MARGIN,
      y: top - 38,
      width,
      height,
    });
    brandX = MARGIN + width + 8;
  }

  page.drawText("MARKETPLACE ZANZIBAR", {
    x: brandX,
    y: top - 28,
    size: 9,
    font: ctx.fonts.bold,
    color: INK,
  });
  drawRight(
    page,
    "Stock Movement Report",
    ctx.fonts.bold,
    8,
    GREEN_DARK,
    CONTENT_RIGHT,
    top - 27,
  );
  const continuationStore = ctx.store
    ? sanitizePdfText(ctx.store.name) || "Store"
    : "All stores";
  drawRight(
    page,
    fitText(continuationStore, ctx.fonts.regular, 6.4, 240),
    ctx.fonts.regular,
    6.4,
    MUTED,
    CONTENT_RIGHT,
    top - 36,
  );

  page.drawLine({
    start: { x: MARGIN, y: top - 44 },
    end: { x: CONTENT_RIGHT, y: top - 44 },
    thickness: 0.7,
    color: GREEN,
  });

  const tableHeaderTop = top - 54;
  drawTableHeader(page, ctx.fonts, tableHeaderTop);
  return tableHeaderTop - TABLE_HEADER_HEIGHT;
}

function drawTypeBadge(
  page: PDFPage,
  movementType: string,
  rowTop: number,
  rowHeight: number,
  fonts: Fonts,
): void {
  const width = 24;
  const height = 10;
  const x = COL.type.x + (COL.type.width - width) / 2;
  const y = rowTop - rowHeight / 2 - height / 2;
  const isIn = movementType === "IN";
  page.drawRectangle({
    x,
    y,
    width,
    height,
    color: isIn ? GREEN : INK,
  });
  const label = isIn ? "IN" : "OUT";
  drawCentered(
    page,
    label,
    fonts.bold,
    6,
    WHITE,
    x,
    width,
    y + (height - 6) / 2 + 0.9,
  );
}

function drawMovementRow(
  page: PDFPage,
  movement: StockMovementRow,
  productLines: string[],
  ctx: RenderContext,
  rowTop: number,
  rowHeight: number,
  zebra: boolean,
): void {
  const rowBottom = rowTop - rowHeight;
  if (zebra) {
    page.drawRectangle({
      x: MARGIN,
      y: rowBottom,
      width: CONTENT_WIDTH,
      height: rowHeight,
      color: TINT,
    });
  }
  page.drawLine({
    start: { x: MARGIN, y: rowBottom },
    end: { x: CONTENT_RIGHT, y: rowBottom },
    thickness: 0.4,
    color: HAIRLINE,
  });

  const firstBaseline = rowTop - 9.4;
  const secondBaseline = rowTop - 17.4;
  const { regular, bold } = ctx.fonts;

  const when = dateParts(movement.date);
  page.drawText(when.date, {
    x: COL.date.x + CELL_PAD,
    y: firstBaseline,
    size: 6.8,
    font: regular,
    color: INK,
  });
  page.drawText(when.time, {
    x: COL.date.x + CELL_PAD,
    y: secondBaseline,
    size: 6.1,
    font: regular,
    color: MUTED,
  });

  const productWidth = COL.product.width - CELL_PAD * 2;
  productLines.forEach((line, index) => {
    page.drawText(line, {
      x: COL.product.x + CELL_PAD,
      y: firstBaseline - index * 8.2,
      size: 7.4,
      font: bold,
      color: INK,
    });
  });

  const subBaseline =
    productLines.length > 1 ? secondBaseline - 8.2 : secondBaseline;
  const subline = [
    movement.barcode,
    movement.category,
    !ctx.store ? movement.supermarketName : null,
  ]
    .filter(Boolean)
    .join("  ·  ");
  page.drawText(fitText(subline, regular, 6, productWidth), {
    x: COL.product.x + CELL_PAD,
    y: subBaseline,
    size: 6,
    font: regular,
    color: MUTED,
  });

  drawTypeBadge(page, movement.movementType, rowTop, rowHeight, ctx.fonts);

  const isIn = movement.movementType === "IN";
  drawRight(
    page,
    `${isIn ? "+" : "-"}${grouped(movement.quantity)}`,
    bold,
    7.5,
    isIn ? GREEN_DARK : INK,
    COL.qty.x + COL.qty.width - CELL_PAD,
    firstBaseline,
  );

  const cost =
    typeof movement.cost === "number"
      ? movement.cost
      : (movement.unitCost ?? 0) * movement.quantity;
  drawRight(
    page,
    grouped(cost),
    bold,
    7.2,
    INK,
    COL.cost.x + COL.cost.width - CELL_PAD,
    firstBaseline,
  );
  if (movement.unitCost !== undefined) {
    drawRight(
      page,
      `@ ${grouped(movement.unitCost)}`,
      regular,
      5.9,
      MUTED,
      COL.cost.x + COL.cost.width - CELL_PAD,
      secondBaseline,
    );
  }

  const profit = movement.profit ?? null;
  drawRight(
    page,
    profit === null ? "-" : grouped(profit),
    profit === null ? regular : bold,
    7.2,
    profit === null ? MUTED : profit >= 0 ? GREEN_DARK : INK,
    COL.profit.x + COL.profit.width - CELL_PAD,
    firstBaseline,
  );

  drawRight(
    page,
    profit === null ? "-" : grouped(movement.discount ?? 0),
    regular,
    7.2,
    profit === null ? MUTED : INK,
    COL.discount.x + COL.discount.width - CELL_PAD,
    firstBaseline,
  );

  drawRight(
    page,
    grouped(movement.stock ?? 0),
    bold,
    7.5,
    INK,
    COL.stock.x + COL.stock.width - CELL_PAD,
    firstBaseline,
  );

  const referenceWidth = COL.reference.width - CELL_PAD * 2;
  page.drawText(
    fitText(
      movement.saleId ? `Sale #${movement.saleId}` : "Stock terminal",
      regular,
      6.8,
      referenceWidth,
    ),
    {
      x: COL.reference.x + CELL_PAD,
      y: firstBaseline,
      size: 6.8,
      font: regular,
      color: INK,
    },
  );
  const actor = movement.performedBy?.name ?? "System";
  const actorLine = [actor, !ctx.store ? movement.supermarketName : null]
    .filter(Boolean)
    .join(" · ");
  page.drawText(fitText(actorLine, regular, 6, referenceWidth), {
    x: COL.reference.x + CELL_PAD,
    y: secondBaseline,
    size: 6,
    font: regular,
    color: MUTED,
  });
}

function drawTotalsRow(page: PDFPage, rowTop: number, ctx: RenderContext): void {
  const rowBottom = rowTop - TOTAL_ROW_HEIGHT;
  page.drawRectangle({
    x: MARGIN,
    y: rowBottom,
    width: CONTENT_WIDTH,
    height: TOTAL_ROW_HEIGHT,
    color: PALE_GREEN,
    borderColor: GREEN,
    borderWidth: 0.8,
  });

  const firstBaseline = rowTop - 10;
  const secondBaseline = rowTop - 19.5;
  const { regular, bold } = ctx.fonts;
  const { totals } = ctx;

  page.drawText("TOTAL", {
    x: COL.product.x + CELL_PAD,
    y: firstBaseline,
    size: 7.6,
    font: bold,
    color: INK,
  });
  page.drawText(
    fitText(
      `${grouped(totals.movementCount)} movements - ${grouped(
        totals.productCount,
      )} products`,
      regular,
      6.2,
      COL.product.width - CELL_PAD * 2,
    ),
    {
      x: COL.product.x + CELL_PAD,
      y: secondBaseline,
      size: 6.2,
      font: regular,
      color: MUTED,
    },
  );

  drawRight(
    page,
    grouped(totals.totalCost),
    bold,
    7.3,
    INK,
    COL.cost.x + COL.cost.width - CELL_PAD,
    firstBaseline,
  );
  drawRight(
    page,
    grouped(totals.saleProfit),
    bold,
    7.3,
    totals.saleProfit >= 0 ? GREEN_DARK : INK,
    COL.profit.x + COL.profit.width - CELL_PAD,
    firstBaseline,
  );
  drawRight(
    page,
    grouped(totals.discount),
    regular,
    7.2,
    INK,
    COL.discount.x + COL.discount.width - CELL_PAD,
    firstBaseline,
  );
  drawRight(
    page,
    grouped(totals.stockOnHand),
    bold,
    7.4,
    INK,
    COL.stock.x + COL.stock.width - CELL_PAD,
    firstBaseline,
  );

  const referenceWidth = COL.reference.width - CELL_PAD * 2;
  const note =
    ctx.movementsTotal > totals.movementCount
      ? `Showing first ${grouped(totals.movementCount)} of ${grouped(
          ctx.movementsTotal,
        )} matching movements`
      : "All matching movements";
  page.drawText(fitText(note, regular, 6.2, referenceWidth), {
    x: COL.reference.x + CELL_PAD,
    y: firstBaseline,
    size: 6.2,
    font: regular,
    color: MUTED,
  });
}

function drawFooter(
  page: PDFPage,
  fonts: Fonts,
  pageNumber: number,
  pageCount: number,
  generatedAt: Date,
): void {
  page.drawLine({
    start: { x: MARGIN, y: 34 },
    end: { x: CONTENT_RIGHT, y: 34 },
    thickness: 0.6,
    color: GREEN,
  });
  page.drawText("Marketplace Zanzibar - Stock Movement Report", {
    x: MARGIN,
    y: 24,
    size: 6.2,
    font: fonts.regular,
    color: MUTED,
  });
  const generated = `Generated ${generatedLabel(generatedAt)} EAT`;
  drawCentered(
    page,
    generated,
    fonts.regular,
    6.2,
    MUTED,
    MARGIN,
    CONTENT_WIDTH,
    24,
  );
  drawRight(
    page,
    `Page ${pageNumber} of ${pageCount}`,
    fonts.bold,
    6.6,
    INK,
    CONTENT_RIGHT,
    24,
  );
}

/**
 * Render the stock movement ledger as a premium PDF. Throws only when
 * pdf-lib itself cannot create the document; missing logo/store images are
 * tolerated and fall back to clean text marks.
 */
export async function renderStockMovementsPdf(
  input: StockMovementsPdfInput,
): Promise<Uint8Array> {
  const generatedAt = input.generatedAt ?? new Date();
  const totals = summarizeStockMovements(input.movements);
  const movementsTotal = Math.max(
    totals.movementCount,
    input.movementsTotal ?? totals.movementCount,
  );

  const pdf = await PDFDocument.create();
  const titleStore = input.store
    ? sanitizePdfText(input.store.name) || "Store"
    : "All stores";
  const title = `Stock Movement Report - ${titleStore}`;
  pdf.setTitle(title);
  pdf.setAuthor("Marketplace Zanzibar");
  pdf.setSubject(
    "Stock movement audit ledger with product cost, profit, discount and stock",
  );
  pdf.setCreator("Marketplace Zanzibar");
  pdf.setProducer("Marketplace Zanzibar");
  pdf.setCreationDate(generatedAt);
  pdf.setModificationDate(generatedAt);

  const fonts: Fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };

  let logo: PDFImage | undefined;
  if (input.logoPng && input.logoPng.length > 0) {
    try {
      logo = await pdf.embedPng(input.logoPng);
    } catch {
      // Fall back to the typographic Marketplace wordmark.
    }
  }

  let storeImage: PDFImage | undefined;
  if (input.store?.imagePng && input.store.imagePng.length > 0) {
    try {
      storeImage = await pdf.embedPng(input.store.imagePng);
    } catch {
      // Fall back to the store initial / Marketplace mark.
    }
  }

  const ctx: RenderContext = {
    fonts,
    logo,
    storeImage,
    store: input.store ?? null,
    filters: (input.filters ?? []).filter(Boolean),
    totals,
    movementsTotal,
    generatedAt,
  };

  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = drawFirstPage(page, ctx);

  input.movements.forEach((movement, index) => {
    const productLines = wrapText(
      movement.productName || "Product",
      fonts.bold,
      7.4,
      COL.product.width - CELL_PAD * 2,
      2,
    );
    const rowHeight = productLines.length > 1 ? 30 : 22;
    const isLast = index === input.movements.length - 1;
    const reserve = isLast ? TOTAL_ROW_HEIGHT + 4 : 0;

    if (y - rowHeight - reserve < BOTTOM_LIMIT) {
      page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = drawContinuationHeader(page, ctx);
    }

    drawMovementRow(
      page,
      movement,
      productLines,
      ctx,
      y,
      rowHeight,
      index % 2 === 1,
    );
    y -= rowHeight;
  });

  if (y - TOTAL_ROW_HEIGHT < BOTTOM_LIMIT) {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = drawContinuationHeader(page, ctx);
  }
  drawTotalsRow(page, y, ctx);

  const pages = pdf.getPages();
  pages.forEach((current, index) => {
    drawFooter(current, fonts, index + 1, pages.length, generatedAt);
  });

  return pdf.save();
}
