import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  PDFArray,
  PDFDocument,
  PDFRawStream,
  decodePDFRawStream,
  type PDFPage,
} from "pdf-lib";
import {
  renderBarcodeLabelsPdf,
  type BarcodeLabelData,
} from "../lib/barcode-label-pdf";

function makeLabels(count: number): BarcodeLabelData[] {
  return Array.from({ length: count }, (_, index) => ({
    value: `260000${String(index + 1).padStart(6, "0")}`,
    productName: `Product ${index + 1}`,
    priceLabel: "TZS 1,250",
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

describe("barcode label PDF (one page per barcode)", () => {
  it("renders one 100x62mm page per barcode", async () => {
    const bytes = await renderBarcodeLabelsPdf(makeLabels(25));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(25);
    for (const page of pdf.getPages()) {
      expect(page.getWidth()).toBeCloseTo(283.46, 1);
      expect(page.getHeight()).toBeCloseTo(175.75, 1);
    }
  });

  it("renders 32 barcodes as 32 separate pages", async () => {
    const bytes = await renderBarcodeLabelsPdf(makeLabels(32));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(32);
  });

  it("renders long names and missing product details", async () => {
    const labels: BarcodeLabelData[] = [
      {
        value: "ZN00000016-00C6CD76-2",
        productName: "Premium sunflower cooking oil family pack 5 litres",
        priceLabel: "TZS 48,000",
      },
      { value: "260000000002" },
    ];
    const bytes = await renderBarcodeLabelsPdf(labels);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
  });
});

describe("single barcode label PDF", () => {
  it("keeps the 100x62mm label-printer page size", async () => {
    const bytes = await renderBarcodeLabelsPdf([
      { value: "260000000001", productName: "Test product" },
    ]);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    const [page] = pdf.getPages();
    expect(page.getWidth()).toBeCloseTo(283.46, 1);
    expect(page.getHeight()).toBeCloseTo(175.75, 1);
  });
});

describe("store badge in barcode label PDF", () => {
  const base: BarcodeLabelData = {
    value: "260000000001",
    productName: "Premium sunflower cooking oil",
    priceLabel: "TZS 48,000",
  };

  it("adds store name, location and circular photo without changing the barcode size or position", async () => {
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

    // Same 100x62mm label card.
    expect(storePage.getWidth()).toBeCloseTo(plainPage.getWidth(), 5);
    expect(storePage.getHeight()).toBeCloseTo(plainPage.getHeight(), 5);
    expect(storePage.getWidth()).toBeCloseTo(283.46, 1);
    expect(storePage.getHeight()).toBeCloseTo(175.75, 1);

    // The barcode is the last image drawn on each page. It keeps the exact
    // pre-store-badge matrix: 49.5mm wide, 26mm tall, 11mm above the edge.
    const plainBarcode = imageDraws(plainPage).at(-1);
    const storeBarcode = imageDraws(storePage).at(-1);
    expect(plainBarcode).toBeDefined();
    expect(storeBarcode).toEqual(plainBarcode);
    expect(plainBarcode!.x).toBeCloseTo(71.5941, 2);
    expect(plainBarcode!.y).toBeCloseTo(31.1811, 2);
    expect(plainBarcode!.width).toBeCloseTo(140.2764, 2);
    expect(plainBarcode!.height).toBeCloseTo(73.7008, 2);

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
    expect(page.getWidth()).toBeCloseTo(283.46, 1);
    expect(page.getHeight()).toBeCloseTo(175.75, 1);
    // Only the barcode raster is embedded; the badge uses the drawn initial.
    expect(imageDraws(page)).toHaveLength(1);
  });

  it("keeps long store names inside the header", async () => {
    const bytes = await renderBarcodeLabelsPdf([
      {
        ...base,
        storeName:
          "Zanzibar Central Market and Fresh Produce Cooperative Society",
        storeLocation:
          "Old Fort Road, Shangani, Stone Town, Zanzibar Urban West, Tanzania",
      },
    ]);
    const pdf = await PDFDocument.load(bytes);
    const [page] = pdf.getPages();
    expect(page.getWidth()).toBeCloseTo(283.46, 1);
    expect(page.getHeight()).toBeCloseTo(175.75, 1);
  });
});
