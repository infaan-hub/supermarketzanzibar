import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import {
  enqueueOfflineSale,
  isQueueableCheckoutError,
  listQueuedOfflineSales,
  syncOfflineSales,
  type OfflineSaleReceiptMeta,
} from "../lib/offline-queue";

const META: OfflineSaleReceiptMeta = {
  items: [{ productName: "Cup Cake", quantity: 1, price: 2000, total: 2000 }],
  subtotal: 2000,
  discount: 0,
  grandTotal: 2000,
  paymentMethod: "cash",
  customerFullName: "Walk-in Customer",
  customerEmail: "",
  createdAt: "2026-01-01T00:00:00.000Z",
};

function installStorageStub() {
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
    dispatchEvent: () => true,
  };
  return store;
}

describe("offline POS queue", () => {
  beforeEach(() => installStorageStub());
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
    vi.restoreAllMocks();
  });

  it("persists queued sales with a stable idempotency key", () => {
    const entry = enqueueOfflineSale(
      {
        barcodes: ["111"],
        paymentMethod: "cash",
        idempotencyKey: "market-pos-test-1",
      },
      META,
    );
    expect(entry.id).toBe("market-pos-test-1");
    const listed = listQueuedOfflineSales();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.payload.idempotencyKey).toBe("market-pos-test-1");
    expect(listed[0]?.receipt.grandTotal).toBe(2000);
  });

  it("syncs FIFO and removes synced sales", async () => {
    enqueueOfflineSale(
      { barcodes: ["111"], paymentMethod: "cash", idempotencyKey: "k1" },
      META,
    );
    enqueueOfflineSale(
      { barcodes: ["222"], paymentMethod: "cash", idempotencyKey: "k2" },
      META,
    );
    const seen: string[] = [];
    const result = await syncOfflineSales(async (payload) => {
      seen.push(payload.idempotencyKey ?? "");
      return {};
    });
    expect(seen).toEqual(["k1", "k2"]);
    expect(result).toEqual({ synced: 2, remaining: 0 });
    expect(listQueuedOfflineSales()).toHaveLength(0);
  });

  it("stops at the first failure, records the attempt, and keeps order", async () => {
    enqueueOfflineSale(
      { barcodes: ["111"], paymentMethod: "cash", idempotencyKey: "k1" },
      META,
    );
    enqueueOfflineSale(
      { barcodes: ["222"], paymentMethod: "cash", idempotencyKey: "k2" },
      META,
    );
    const result = await syncOfflineSales(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(result.synced).toBe(0);
    expect(result.remaining).toBe(2);
    const [first] = listQueuedOfflineSales();
    expect(first?.id).toBe("k1");
    expect(first?.attempts).toBe(1);
    expect(first?.lastError).toContain("Failed to fetch");
  });

  it("queues only transport/5xx failures, not client rejections", () => {
    expect(isQueueableCheckoutError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isQueueableCheckoutError(new ApiError("Server error", 500))).toBe(true);
    expect(isQueueableCheckoutError(new ApiError("Invalid barcode", 400))).toBe(false);
    expect(isQueueableCheckoutError(new ApiError("Conflict", 409))).toBe(false);
  });
});
