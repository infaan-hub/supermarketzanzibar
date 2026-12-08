import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  renderBarcodeLabelsPdf,
  renderBarcodeLabelSheetPdf,
  type BarcodeLabelData,
} from "../lib/barcode-label-pdf";

function makeLabels(count: number): BarcodeLabelData[] {
  return Array.from({ length: count }, (_, index) => ({
    value: `260000${String(index + 1).padStart(6, "0")}`,
    productName: `Product ${index + 1}`,
    categoryName: "General",
    priceLabel: "TZS 1,250",
    supermarket: {
      name: "Infaan Supermarket",
      location: "Stone Town",
      phone: "+255 711 252 758",
      logoData: null,
      logoContentType: null,
    },
  }));
}

describe("barcode label sheet PDF (32-up)", () => {
  it("tiles 32 labels onto one portrait A4 page", async () => {
    const bytes = await renderBarcodeLabelSheetPdf(makeLabels(32));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    const [page] = pdf.getPages();
    expect(page.getWidth()).toBeCloseTo(595.28, 1);
    expect(page.getHeight()).toBeCloseTo(841.89, 1);
  });

  it("starts a second sheet at label 33", async () => {
    const bytes = await renderBarcodeLabelSheetPdf(makeLabels(33));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
  });

  it("renders long names and missing supermarket branding", async () => {
    const labels: BarcodeLabelData[] = [
      {
        value: "260000000001",
        productName: "Premium sunflower cooking oil family pack 5 litres",
        categoryName: "Cooking Oil",
        priceLabel: "TZS 48,000",
        supermarket: null,
      },
      {
        value: "260000000002",
        productName: "Premium sunflower cooking oil family pack 5 litres",
        categoryName: "Cooking Oil",
        priceLabel: "TZS 48,000",
        supermarket: {
          name: "Infaan Supermarket",
          location: "Stone Town, Zanzibar",
          phone: "+255 711 252 758",
          logoData: null,
          logoContentType: null,
        },
      },
    ];
    const bytes = await renderBarcodeLabelSheetPdf(labels);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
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
