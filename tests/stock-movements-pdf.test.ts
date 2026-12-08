import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  renderStockMovementsPdf,
  summarizeStockMovements,
} from "../lib/stock-movements-pdf";
import type { StockMovementRow } from "../types/api";

function movement(
  overrides: Partial<StockMovementRow> &
    Pick<StockMovementRow, "id" | "movementType" | "quantity">,
): StockMovementRow {
  return {
    productId: "1",
    productName: "Test product",
    barcode: "1234567890123",
    category: "General",
    saleId: null,
    date: "2026-12-08T09:30:00.000Z",
    performedBy: {
      id: "9",
      name: "Amina",
      role: "manager",
      supermarketId: "1",
      supermarketName: "Test Store",
    },
    ...overrides,
  };
}

describe("stock movement PDF totals", () => {
  it("aggregates IN/OUT units, cost, sales profit, discount and stock", () => {
    const totals = summarizeStockMovements([
      movement({
        id: "1",
        movementType: "IN",
        quantity: 10,
        unitCost: 1000,
        cost: 10000,
        profit: null,
        discount: 0,
        stock: 15,
        supermarketName: "Test Store",
      }),
      movement({
        id: "2",
        movementType: "OUT",
        quantity: 2,
        unitCost: 1000,
        cost: 2000,
        profit: 500,
        discount: 100,
        stock: 15,
        saleId: "7",
        supermarketName: "Test Store",
      }),
      movement({
        id: "3",
        productId: "2",
        productName: "Second product",
        movementType: "OUT",
        quantity: 3,
        unitCost: 1000,
        cost: 3000,
        profit: 300,
        discount: 30,
        stock: 7,
        saleId: "8",
        supermarketName: "Test Store",
      }),
    ]);

    expect(totals).toMatchObject({
      movementCount: 3,
      productCount: 2,
      storeCount: 1,
      totalIn: 10,
      totalOut: 5,
      netChange: 5,
      costIn: 10000,
      costOut: 5000,
      totalCost: 15000,
      saleProfit: 800,
      discount: 130,
      stockOnHand: 22,
    });
  });

  it("renders a multi-page landscape ledger with report metadata", async () => {
    const movements = Array.from({ length: 40 }, (_, index) =>
      movement({
        id: String(index + 1),
        productId: String((index % 6) + 1),
        productName:
          index % 3 === 0
            ? "Premium sunflower cooking oil family pack 5 litres"
            : `Product ${index + 1}`,
        movementType: index % 2 === 0 ? "IN" : "OUT",
        quantity: index + 1,
        unitCost: 1250,
        cost: (index + 1) * 1250,
        profit: index % 2 === 0 ? null : 450,
        discount: index % 2 === 0 ? 0 : 25,
        stock: 30 - (index % 7),
        saleId: index % 2 === 0 ? null : String(index + 100),
        supermarketName: "Test Store",
      }),
    );

    const bytes = await renderStockMovementsPdf({
      movements,
      movementsTotal: movements.length,
      store: {
        name: "Test Store",
        location: "Stone Town, Zanzibar",
        phone: "+255 711 000 000",
      },
      filters: [
        "Type: All movement types",
        "Staff: All staff",
        "Dates: All dates",
      ],
      generatedAt: new Date("2026-12-08T20:30:00.000Z"),
    });

    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getTitle()).toBe("Stock Movement Report - Test Store");
    expect(pdf.getAuthor()).toBe("Marketplace Zanzibar");
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    const [page] = pdf.getPages();
    expect(page.getWidth()).toBeCloseTo(841.89, 1);
    expect(page.getHeight()).toBeCloseTo(595.28, 1);
  });

  it("sanitizes characters the standard PDF fonts cannot encode", async () => {
    const bytes = await renderStockMovementsPdf({
      movements: [
        movement({
          id: "1",
          productName: "Rice 🍚 متجر",
          category: "Grains 🍚",
          movementType: "IN",
          quantity: 4,
          unitCost: 900,
          cost: 3600,
          profit: null,
          discount: 0,
          stock: 9,
          saleId: null,
        }),
      ],
      movementsTotal: 1,
      store: { name: "متجر زنجبار 🏪", location: "Stone Town", phone: "+255 711 000 000" },
      filters: ["Type: All movement types"],
      generatedAt: new Date("2026-12-08T20:30:00.000Z"),
    });

    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe("Stock Movement Report - Store");
  });

  it("still renders a valid one-page PDF with no movements", async () => {
    const bytes = await renderStockMovementsPdf({
      movements: [],
      movementsTotal: 0,
      store: null,
      filters: ["Type: All movement types"],
      generatedAt: new Date("2026-12-08T20:30:00.000Z"),
    });

    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe("Stock Movement Report - All stores");
  });
});
