import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  renderBarcodeLabelsPdf,
  type BarcodeLabelData,
} from "../lib/barcode-label-pdf";

function makeLabels(count: number): BarcodeLabelData[] {
  return Array.from({ length: count }, (_, index) => ({
    value: `260000${String(index + 1).padStart(6, "0")}`,
    productName: `Product ${index + 1}`,
    categoryName: "General",
    priceLabel: "TZS 1,250",
  }));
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
        categoryName: "Cooking Oil",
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
