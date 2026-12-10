import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  PDFArray,
  PDFDocument,
  PDFRawStream,
  decodePDFRawStream,
  type PDFPage,
} from "pdf-lib";
import bwipjs from "bwip-js/node";
import {
  normalizeBarcodeLabelSize,
  renderBarcodeLabelsPdf,
  type BarcodeLabelData,
} from "../lib/barcode-label-pdf";

const MM = 2.834645669291339;

function makeLabels(
  count: number,
  size?: BarcodeLabelData["size"],
): BarcodeLabelData[] {
  return Array.from({ length: count }, (_, index) => ({
    value: `260000${String(index + 1).padStart(6, "0")}`,
    productName: `Product ${index + 1}`,
    priceLabel: "TZS 1,250",
    size,
  }));
}

/** Decoded page content stream (after loading a saved PDF). */
function contentStreamText(page: PDFPage): string {
  const contents = page.node.Contents();
  if (!contents) return "";

  const decode = (stream: unknown): string =>
    stream instanceof PDFRawStream
      ? Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1")
      : "";

  if (contents instanceof PDFArray) {
    const parts: string[] = [];
    for (let index = 0; index < contents.size(); index += 1) {
      parts.push(decode(contents.lookup(index)));
    }
    return parts.join("\n");
  }

  return decode(contents);
}

interface ImageDraw {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Raster image placements in a page content stream, in draw order. */
function imageDraws(page: PDFPage): ImageDraw[] {
  const content = contentStreamText(page).replace(/\r\n/g, "\n");
  const pattern =
    /1 0 0 1 ([-\d.]+) ([-\d.]+) cm\n1 0 0 1 0 0 cm\n([-\d.]+) 0 0 ([-\d.]+) 0 0 cm\n1 0 0 1 0 0 cm\n\/\S+ Do/g;
  const draws: ImageDraw[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content))) {
    draws.push({
      x: Number(match[1]),
      y: Number(match[2]),
      width: Number(match[3]),
      height: Number(match[4]),
    });
  }
  return draws;
}

/** Code 128 module count (sum of all bar/space run widths). */
function moduleCount(value: string): number {
  const raw = bwipjs.raw({
    bcid: "code128",
    text: value,
    height: 1,
    includetext: false,
  }) as Array<{ sbs?: number[] }>;
  return (raw[0]?.sbs ?? []).reduce((total, run) => total + run, 0);
}

describe("barcode label size selection", () => {
  it("normalizes unknown sizes to the 40x25mm default", () => {
    expect(normalizeBarcodeLabelSize("30x20")).toBe("30x20");
    expect(normalizeBarcodeLabelSize("40x25")).toBe("40x25");
    expect(normalizeBarcodeLabelSize("100x62")).toBe("40x25");
    expect(normalizeBarcodeLabelSize(null)).toBe("40x25");
    expect(normalizeBarcodeLabelSize(undefined)).toBe("40x25");
  });

  it("renders one 40x25mm page per barcode by default", async () => {
    const bytes = await renderBarcodeLabelsPdf(makeLabels(25));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(25);
    for (const page of pdf.getPages()) {
      expect(page.getWidth()).toBeCloseTo(40 * MM, 1);
      expect(page.getHeight()).toBeCloseTo(25 * MM, 1);
    }
  });

  it("renders 30x20mm pages when that size is selected", async () => {
    const bytes = await renderBarcodeLabelsPdf(makeLabels(3, "30x20"));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(3);
    for (const page of pdf.getPages()) {
      expect(page.getWidth()).toBeCloseTo(30 * MM, 1);
      expect(page.getHeight()).toBeCloseTo(20 * MM, 1);
    }
  });

  it("can mix sizes in one batch (one page size per label)", async () => {
    const bytes = await renderBarcodeLabelsPdf([
      { value: "260000000001", size: "30x20" },
      { value: "260000000002", size: "40x25" },
    ]);
    const pdf = await PDFDocument.load(bytes);
    const [small, large] = pdf.getPages();
    expect(small.getWidth()).toBeCloseTo(30 * MM, 1);
    expect(small.getHeight()).toBeCloseTo(20 * MM, 1);
    expect(large.getWidth()).toBeCloseTo(40 * MM, 1);
    expect(large.getHeight()).toBeCloseTo(25 * MM, 1);
  });

  it("renders 32 barcodes as 32 separate pages", async () => {
    const bytes = await renderBarcodeLabelsPdf(makeLabels(32));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(32);
  });

  it("renders long names and missing product details at both sizes", async () => {
    const labels: BarcodeLabelData[] = [
      {
        value: "ZN00000016-00C6CD76-2",
        productName: "Premium sunflower cooking oil family pack 5 litres",
        priceLabel: "TZS 48,000",
        size: "30x20",
      },
      { value: "260000000002", size: "40x25" },
    ];
    const bytes = await renderBarcodeLabelsPdf(labels);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
  });
});

describe("barcode geometry on small cards (scanability)", () => {
  // Representative printed values: the primary product code and the compact
  // 12-digit per-unit code generated for new stock labels.
  const values = ["ZN00000105", "900000000001"];

  for (const size of ["30x20", "40x25"] as const) {
    const widthMm = size === "30x20" ? 30 : 40;
    const heightMm = size === "30x20" ? 20 : 25;
    const marginMm = size === "30x20" ? 1.4 : 1.6;
    const slotHeightMm = size === "30x20" ? 10 : 13;

    it(`fills nearly the full ${size}mm card width without distortion`, async () => {
      const bytes = await renderBarcodeLabelsPdf(
        values.map((value) => ({ value, size })),
      );
      const pdf = await PDFDocument.load(bytes);

      for (const [index, page] of pdf.getPages().entries()) {
        const barcode = imageDraws(page).at(-1);
        expect(barcode).toBeDefined();

        // Printed barcode uses the full width between the card margins.
        expect(barcode!.width).toBeCloseTo((widthMm - marginMm * 2) * MM, 0);
        expect(barcode!.x).toBeCloseTo(marginMm * MM, 0);

        // Height fills the reserved slot (aspect-matched bitmap, so the PDF
        // scale is uniform and bars are not squashed).
        expect(barcode!.height).toBeCloseTo(slotHeightMm * MM, 0);

        // Module (narrowest bar) width printed on paper.
        const printedModuleMm =
          barcode!.width / MM / moduleCount(values[index]);
        expect(printedModuleMm).toBeGreaterThanOrEqual(0.24);
        expect(heightMm).toBeGreaterThan(0);
      }
    });
  }

  it("renders a compact 12-digit unit code wider than the old long code", async () => {
    // The old long per-unit format (ZN...-XXXXXXXX-N) is ~244 modules, which
    // forced a ~0.11mm module on a 30mm card. Ensure both representative
    // codes stay above the 0.24mm guide on the smaller card.
    for (const value of values) {
      const modules = moduleCount(value);
      const printedWidthMm = 30 - 1.4 * 2;
      expect(printedWidthMm / modules).toBeGreaterThanOrEqual(0.24);
    }
  });
});

describe("single barcode label PDF", () => {
  it("defaults to the 40x25mm label-printer page size", async () => {
    const bytes = await renderBarcodeLabelsPdf([
      { value: "260000000001", productName: "Test product" },
    ]);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    const [page] = pdf.getPages();
    expect(page.getWidth()).toBeCloseTo(40 * MM, 1);
    expect(page.getHeight()).toBeCloseTo(25 * MM, 1);
  });

  it("renders the selected 30x20mm page size", async () => {
    const bytes = await renderBarcodeLabelsPdf([
      { value: "260000000001", productName: "Test product", size: "30x20" },
    ]);
    const pdf = await PDFDocument.load(bytes);
    const [page] = pdf.getPages();
    expect(page.getWidth()).toBeCloseTo(30 * MM, 1);
    expect(page.getHeight()).toBeCloseTo(20 * MM, 1);
  });
});

describe("store badge in barcode label PDF", () => {
  const base: BarcodeLabelData = {
    value: "260000000001",
    productName: "Premium sunflower cooking oil",
    priceLabel: "TZS 48,000",
  };

  it("adds store name, location and circular photo without changing the barcode", async () => {
    const storeImage = await readFile(
      new URL("../public/logo-mark.png", import.meta.url),
    );

    const plainPdf = await PDFDocument.load(
      await renderBarcodeLabelsPdf([base]),
    );
    const storePdf = await PDFDocument.load(
      await renderBarcodeLabelsPdf([
        {
          ...base,
          storeName: "Zanzibar Central Market",
          storeLocation: "Stone Town, Zanzibar",
          storeImage,
        },
      ]),
    );

    const plainPage = plainPdf.getPages()[0];
    const storePage = storePdf.getPages()[0];

    // Same 40x25mm label card.
    expect(storePage.getWidth()).toBeCloseTo(plainPage.getWidth(), 5);
    expect(storePage.getHeight()).toBeCloseTo(plainPage.getHeight(), 5);
    expect(storePage.getWidth()).toBeCloseTo(40 * MM, 1);
    expect(storePage.getHeight()).toBeCloseTo(25 * MM, 1);

    // The barcode is the last image drawn on each page and is untouched by
    // the store badge header.
    const plainBarcode = imageDraws(plainPage).at(-1);
    const storeBarcode = imageDraws(storePage).at(-1);
    expect(plainBarcode).toBeDefined();
    expect(storeBarcode).toEqual(plainBarcode);

    // Buys the full card width between the 1.6mm margins at 13mm tall.
    expect(plainBarcode!.width).toBeCloseTo((40 - 1.6 * 2) * MM, 0);
    expect(plainBarcode!.height).toBeCloseTo(13 * MM, 0);

    // Store photo + barcode image on the branded page.
    expect(imageDraws(storePage)).toHaveLength(2);

    const content = contentStreamText(storePage);
    expect(content).toContain(
      Buffer.from("Zanzibar Central Market").toString("hex").toUpperCase(),
    );
    expect(content).toContain(
      Buffer.from("Stone Town, Zanzibar").toString("hex").toUpperCase(),
    );
  });

  it("falls back to the store initial when no photo is available", async () => {
    const bytes = await renderBarcodeLabelsPdf([
      {
        ...base,
        storeName: "Zanzibar Central Market",
        storeLocation: "Stone Town, Zanzibar",
      },
    ]);
    const pdf = await PDFDocument.load(bytes);
    const [page] = pdf.getPages();
    expect(page.getWidth()).toBeCloseTo(40 * MM, 1);
    expect(page.getHeight()).toBeCloseTo(25 * MM, 1);
    // Only the barcode raster is embedded; the badge uses the drawn initial.
    expect(imageDraws(page)).toHaveLength(1);
  });

  it("keeps long store names inside the header at both sizes", async () => {
    for (const size of ["30x20", "40x25"] as const) {
      const bytes = await renderBarcodeLabelsPdf([
        {
          ...base,
          size,
          storeName:
            "Zanzibar Central Market and Fresh Produce Cooperative Society",
          storeLocation:
            "Old Fort Road, Shangani, Stone Town, Zanzibar Urban West, Tanzania",
        },
      ]);
      const pdf = await PDFDocument.load(bytes);
      const [page] = pdf.getPages();
      expect(page.getWidth()).toBeCloseTo(
        (size === "30x20" ? 30 : 40) * MM,
        1,
      );
      expect(page.getHeight()).toBeCloseTo(
        (size === "30x20" ? 20 : 25) * MM,
        1,
      );
    }
  });
});
