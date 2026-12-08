// Receipt PNG rendering for sharing.
//
// Draws the full POS receipt (store, order, control number, payment,
// customer, date, items, totals, footer) onto a canvas as a crisp
// thermal-style image (white paper, black mono text) so it can be shared
// via the Web Share API or downloaded. All amounts arrive pre-formatted
// from the caller so this module stays dependency-free.

export interface ReceiptImageItem {
  name: string;
  quantity: number;
  /** Unit price label, e.g. "TSh 300" — drawn as "TSh 300 each" when set. */
  priceLabel?: string;
  amountLabel: string;
}

export interface ReceiptImageInput {
  saleId: string;
  controlNumber: string;
  storeName: string;
  storeLocationLine?: string;
  paidBadge: string;
  paymentMethodLabel: string;
  paymentStatusText: string;
  customer: string;
  customerEmail?: string;
  dateLabel: string;
  items: ReceiptImageItem[];
  subtotalLabel: string;
  discountLabel?: string;
  deliveryLabel?: string;
  grandTotalLabel: string;
  footerText: string;
}

/** Word-wrap `text` to `maxWidth` using the supplied measurer. Long words
 *  are broken by character so control numbers never overflow the paper. */
export function wrapText(
  text: string,
  maxWidth: number,
  measure: (value: string) => number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];

  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    let rest = word;
    while (rest.length > 0 && measure(rest) > maxWidth) {
      let cut = 1;
      while (cut < rest.length && measure(rest.slice(0, cut + 1)) <= maxWidth) {
        cut += 1;
      }
      if (line) {
        lines.push(line);
        line = "";
      }
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (!rest) continue;
    const candidate = line ? `${line} ${rest}` : rest;
    if (measure(candidate) <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = rest;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [""];
}

const WIDTH = 420;
const SCALE = 2;
const PAD = 30;
const CONTENT_WIDTH = WIDTH - PAD * 2;
const GREEN_BAR = "#4CAF50";
const INK = "#111111";
const MUTED = "#555555";
const HAIRLINE = "#9a9a9a";

function font(weight: number, size: number): string {
  return `${weight} ${size}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
}

/** Render the receipt to a PNG blob sized exactly to its content. */
export async function createReceiptImageBlob(
  input: ReceiptImageInput,
): Promise<Blob | null> {
  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");
  if (!measureCtx) return null;

  const wrap = (text: string, weight: number, size: number, maxWidth: number) => {
    measureCtx.font = font(weight, size);
    return wrapText(text, maxWidth, (value) => measureCtx.measureText(value).width);
  };

  const orderText = `${input.storeName} · Order #${input.saleId}`;
  const orderLines = wrap(orderText, 600, 17, CONTENT_WIDTH);
  const locationLines = input.storeLocationLine
    ? wrap(input.storeLocationLine, 400, 13, CONTENT_WIDTH)
    : [];

  const valueColumnWidth = CONTENT_WIDTH - 150;
  const controlLines = wrap(input.controlNumber || "—", 600, 13.5, valueColumnWidth);
  const paymentLines = wrap(
    `${input.paymentMethodLabel} ${input.paymentStatusText}`,
    600,
    13.5,
    valueColumnWidth,
  );
  const customerLines = wrap(input.customer, 600, 13.5, valueColumnWidth);
  const dateLines = wrap(input.dateLabel, 600, 13.5, valueColumnWidth);

  measureCtx.font = font(700, 13.5);
  const amountColumnWidth =
    Math.max(70, ...input.items.map((item) => measureCtx.measureText(item.amountLabel).width)) + 12;
  const itemNameWidth = CONTENT_WIDTH - amountColumnWidth;
  const itemBlocks = input.items.map((item) => ({
    nameLines: wrap(`×${item.quantity} ${item.name}`, 600, 13.5, itemNameWidth),
    priceLabel: item.priceLabel,
    amountLabel: item.amountLabel,
  }));

  const footerLines = wrap(input.footerText, 400, 12.5, CONTENT_WIDTH);

  // Generous height estimate; the final image is cropped to the drawn end.
  let estimated = 10 + 26 + 30 + 12 + 28 + 14;
  estimated += orderLines.length * 23 + 8;
  if (locationLines.length > 0) estimated += locationLines.length * 18 + 12;
  estimated += 20;
  estimated +=
    controlLines.length * 19 +
    paymentLines.length * 19 +
    customerLines.length * 19 +
    (input.customerEmail ? 16 : 0) +
    dateLines.length * 19 +
    24;
  estimated += 20 + 20;
  for (const block of itemBlocks) {
    estimated += block.nameLines.length * 19 + (block.priceLabel ? 16 : 0) + 10;
  }
  estimated += 16 + 20 + 20 + (input.discountLabel ? 20 : 0) + (input.deliveryLabel ? 20 : 0) + 30;
  estimated += footerLines.length * 18 + 56;
  estimated = Math.ceil(estimated * 1.15) + 80;

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * SCALE;
  canvas.height = estimated * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(SCALE, SCALE);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, WIDTH, estimated);
  ctx.fillStyle = GREEN_BAR;
  ctx.fillRect(0, 0, WIDTH, 10);

  const centerX = WIDTH / 2;
  let y = 10 + PAD;

  const drawCenteredLines = (
    lines: string[],
    weight: number,
    size: number,
    color: string,
    lineHeight: number,
  ) => {
    ctx.font = font(weight, size);
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    for (const line of lines) {
      y += lineHeight;
      ctx.fillText(line, centerX, y);
    }
    ctx.textAlign = "left";
  };

  const drawDivider = () => {
    y += 12;
    ctx.strokeStyle = HAIRLINE;
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(PAD, y);
    ctx.lineTo(WIDTH - PAD, y);
    ctx.stroke();
    ctx.setLineDash([]);
    y += 10;
  };

  drawCenteredLines(["Payment received"], 700, 21, INK, 28);
  y += 10;

  // Paid / Pending badge, sized to its text.
  ctx.font = font(700, 11);
  const badgeText = input.paidBadge.toUpperCase();
  const badgeW = ctx.measureText(badgeText).width + 22;
  const badgeH = 24;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.strokeRect(centerX - badgeW / 2, y, badgeW, badgeH);
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.fillText(badgeText, centerX, y + 16);
  ctx.textAlign = "left";
  y += badgeH + 14;

  y += 4;
  drawCenteredLines(orderLines, 600, 17, INK, 23);
  if (locationLines.length > 0) {
    y += 4;
    drawCenteredLines(locationLines, 400, 13, MUTED, 18);
  }

  drawDivider();

  const drawRow = (
    label: string,
    valueLines: string[],
    emailLine?: string,
  ) => {
    ctx.font = font(400, 13);
    ctx.fillStyle = MUTED;
    ctx.fillText(label, PAD, y + 14);
    ctx.font = font(600, 13.5);
    ctx.fillStyle = INK;
    ctx.textAlign = "right";
    valueLines.forEach((line, index) => {
      ctx.fillText(line, WIDTH - PAD, y + 14 + index * 19);
    });
    ctx.textAlign = "left";
    y += Math.max(1, valueLines.length) * 19;
    if (emailLine) {
      ctx.font = font(400, 11.5);
      ctx.fillStyle = MUTED;
      ctx.textAlign = "right";
      ctx.fillText(emailLine, WIDTH - PAD, y + 12);
      ctx.textAlign = "left";
      y += 16;
    }
    y += 5;
  };

  drawRow("Control number", controlLines);
  drawRow("Payment", paymentLines);
  drawRow("Customer", customerLines, input.customerEmail);
  drawRow("Date", dateLines);

  drawDivider();

  ctx.font = font(700, 12);
  ctx.fillStyle = INK;
  ctx.fillText("ITEM", PAD, y + 14);
  ctx.textAlign = "right";
  ctx.fillText("AMOUNT", WIDTH - PAD, y + 14);
  ctx.textAlign = "left";
  y += 22;

  for (const block of itemBlocks) {
    ctx.font = font(600, 13.5);
    ctx.fillStyle = INK;
    block.nameLines.forEach((line, index) => {
      ctx.fillText(line, PAD, y + 14 + index * 19);
    });
    ctx.font = font(700, 13.5);
    ctx.textAlign = "right";
    ctx.fillText(block.amountLabel, WIDTH - PAD, y + 14);
    ctx.textAlign = "left";
    y += block.nameLines.length * 19;
    if (block.priceLabel) {
      ctx.font = font(400, 11.5);
      ctx.fillStyle = MUTED;
      ctx.fillText(`${block.priceLabel} each`, PAD, y + 12);
      ctx.fillStyle = INK;
      y += 16;
    }
    y += 10;
  }

  y += 6;
  const drawTotalRow = (label: string, value: string, strong = false) => {
    ctx.font = font(strong ? 700 : 400, strong ? 16 : 13.5);
    ctx.fillStyle = strong ? INK : MUTED;
    ctx.fillText(label, PAD, y + 15);
    ctx.textAlign = "right";
    ctx.fillText(value, WIDTH - PAD, y + 15);
    ctx.textAlign = "left";
    y += strong ? 26 : 20;
  };

  drawTotalRow("Subtotal", input.subtotalLabel);
  if (input.discountLabel) drawTotalRow("Discount", `−${input.discountLabel}`);
  if (input.deliveryLabel) drawTotalRow("Delivery", input.deliveryLabel);

  y += 6;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(WIDTH - PAD, y);
  ctx.stroke();
  y += 4;
  drawTotalRow("Total paid", input.grandTotalLabel, true);

  y += 12;
  drawCenteredLines(footerLines, 400, 12.5, MUTED, 18);

  const finalHeight = Math.ceil(y + PAD);
  const out = document.createElement("canvas");
  out.width = WIDTH * SCALE;
  out.height = finalHeight * SCALE;
  const outCtx = out.getContext("2d");
  if (!outCtx) return null;
  outCtx.drawImage(canvas, 0, 0, out.width, out.height, 0, 0, out.width, out.height);

  return new Promise<Blob | null>((resolve) => {
    out.toBlob((blob) => resolve(blob), "image/png");
  });
}
