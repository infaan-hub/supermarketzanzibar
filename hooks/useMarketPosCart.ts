// Market POS barcode-level cart.
//
// Each scan is one physical stock label, so duplicate scans can be rejected
// and the checkout API can stamp the exact sold labels. State is persisted to
// localStorage between the camera, cart, and receipt routes.

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, submitCheckout } from "@/lib/api";

export interface MarketPosScan {
  barcode: string;
  /** Empty while `pending` (optimistic); filled by `settleScan`. */
  productId: string;
  productName: string;
  /** Price of the scanned package (unit price × quantity multiplier). */
  price: number;
  unitPrice: number;
  quantityMultiplier: number;
  unitId: string | null;
  scannedAt: string;
  /** Provisional: decoded instantly, verification still running in the
   *  background. Pending scans are excluded from totals and checkout. */
  pending?: boolean;
}

export interface MarketPosGroup {
  productId: string;
  productName: string;
  unitPrice: number;
  quantityMultiplier: number;
  quantity: number;
  total: number;
  scans: MarketPosScan[];
}

export type MarketPosPaymentMethod =
  | "cash"
  | "mobile_money"
  | "card"
  | "bank_transfer";

export interface MarketPosReceipt {
  saleId: string;
  controlNumber: string;
  customerFullName: string;
  customerEmail: string;
  subtotal: number;
  discount: number;
  grandTotal: number;
  items: Array<{
    productName: string;
    quantity: number;
    price: number;
    total: number;
  }>;
  paymentMethod: string;
  createdAt: string;
}

export const MARKET_POS_SCANS_KEY = "ss_market_pos_scans";
export const MARKET_POS_PAYMENT_KEY = "ss_market_pos_payment";
export const MARKET_POS_DISCOUNT_KEY = "ss_market_pos_discount";
export const MARKET_POS_RECEIPT_KEY = "ss_market_pos_receipt";

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function readMarketPosReceipt(): MarketPosReceipt | null {
  return readJson<MarketPosReceipt | null>(MARKET_POS_RECEIPT_KEY, null);
}

export function useMarketPosCart() {
  const [scans, setScans] = useState<MarketPosScan[]>(() =>
    // A scan persisted while still verifying was never confirmed; drop it
    // on reload so an unverified label can never reach checkout.
    readJson<MarketPosScan[]>(MARKET_POS_SCANS_KEY, []).filter(
      (scan) => !scan.pending,
    ),
  );
  // Mirror state in a ref so a second camera frame cannot add the same label
  // before React has committed the first scan.
  const scansRef = useRef<MarketPosScan[]>(scans);
  const [paymentMethod, setPaymentMethod] = useState<MarketPosPaymentMethod>(
    () => readJson<MarketPosPaymentMethod>(MARKET_POS_PAYMENT_KEY, "cash"),
  );
  const [discount, setDiscountState] = useState<number>(() => {
    const saved = readJson<number>(MARKET_POS_DISCOUNT_KEY, 0);
    return Number.isFinite(saved) && saved > 0 ? saved : 0;
  });
  const [checkingOut, setCheckingOut] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<MarketPosReceipt | null>(null);

  useEffect(() => {
    scansRef.current = scans;
    try {
      window.localStorage.setItem(MARKET_POS_SCANS_KEY, JSON.stringify(scans));
    } catch {
      // ignore
    }
  }, [scans]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        MARKET_POS_PAYMENT_KEY,
        JSON.stringify(paymentMethod),
      );
    } catch {
      // ignore
    }
  }, [paymentMethod]);

  useEffect(() => {
    try {
      if (discount > 0) {
        window.localStorage.setItem(
          MARKET_POS_DISCOUNT_KEY,
          JSON.stringify(discount),
        );
      } else {
        window.localStorage.removeItem(MARKET_POS_DISCOUNT_KEY);
      }
    } catch {
      // ignore
    }
  }, [discount]);

  const groups = useMemo(() => {
    const byProduct = new Map<string, MarketPosGroup>();
    for (const scan of scans) {
      // Pending scans have no product yet: keep each in its own group so
      // its verifying chip never merges into a settled product line.
      const groupKey = scan.pending
        ? `pending:${scan.barcode}`
        : scan.productId;
      let group = byProduct.get(groupKey);
      if (!group) {
        group = {
          productId: scan.pending ? scan.barcode : scan.productId,
          productName: scan.productName,
          unitPrice: scan.unitPrice,
          quantityMultiplier: scan.quantityMultiplier,
          quantity: 0,
          total: 0,
          scans: [],
        };
        byProduct.set(groupKey, group);
      }
      group.quantity += 1;
      group.total += scan.price;
      group.scans.push(scan);
    }
    return Array.from(byProduct.values());
  }, [scans]);

  const subtotal = useMemo(
    () =>
      scans
        .filter((scan) => !scan.pending)
        .reduce((sum, scan) => sum + scan.price, 0),
    [scans],
  );

  const pendingCount = useMemo(
    () => scans.filter((scan) => scan.pending).length,
    [scans],
  );
  const grandTotal = Math.max(0, subtotal - discount);
  const itemCount = scans.length;
  const baseUnitCount = useMemo(
    () =>
      scans
        .filter((scan) => !scan.pending)
        .reduce(
          (sum, scan) => sum + Math.max(1, Math.ceil(scan.quantityMultiplier)),
          0,
        ),
    [scans],
  );

  const hasBarcode = useCallback(
    (barcode: string) =>
      scansRef.current.some((scan) => scan.barcode === barcode),
    [],
  );

  const isPendingScan = useCallback(
    (barcode: string) =>
      scansRef.current.some(
        (scan) => scan.barcode === barcode && scan.pending,
      ),
    [],
  );

  /**
   * Optimistically add a just-decoded label before verification finishes.
   * Returns false when the barcode is already in the cart (settled or
   * verifying) so the caller can decline-buzz immediately.
   */
  const addProvisionalScan = useCallback((barcode: string): boolean => {
    if (scansRef.current.some((scan) => scan.barcode === barcode)) {
      return false;
    }
    const next: MarketPosScan[] = [
      ...scansRef.current,
      {
        barcode,
        productId: "",
        productName: barcode,
        price: 0,
        unitPrice: 0,
        quantityMultiplier: 1,
        unitId: null,
        scannedAt: new Date().toISOString(),
        pending: true,
      },
    ];
    scansRef.current = next;
    setScans(next);
    return true;
  }, []);

  /**
   * Fill in a provisional scan once background verification succeeds.
   * No-op when the cashier already removed the chip while it verified.
   */
  const settleScan = useCallback(
    (
      barcode: string,
      data: Omit<MarketPosScan, "barcode" | "scannedAt" | "pending">,
    ): boolean => {
      const index = scansRef.current.findIndex(
        (scan) => scan.barcode === barcode && scan.pending,
      );
      if (index < 0) return false;
      const next = scansRef.current.map((scan) =>
        scan.barcode === barcode && scan.pending
          ? { ...scan, ...data, pending: false }
          : scan,
      );
      scansRef.current = next;
      setScans(next);
      return true;
    },
    [],
  );

  /** Add one scanned label. Returns false when it is already in the cart. */
  const addScan = useCallback(
    (scan: Omit<MarketPosScan, "scannedAt">): boolean => {
      if (
        scansRef.current.some((item) => item.barcode === scan.barcode)
      ) {
        return false;
      }
      const next = [
        ...scansRef.current,
        { ...scan, scannedAt: new Date().toISOString() },
      ];
      scansRef.current = next;
      setScans(next);
      return true;
    },
    [],
  );

  /** Set the optional discount amount, clamped to the cart subtotal. */
  const setDiscount = useCallback((value: number) => {
    const clean = Number.isFinite(value) ? Math.max(0, value) : 0;
    const currentSubtotal = scansRef.current.reduce(
      (sum, scan) => sum + scan.price,
      0,
    );
    setDiscountState(Math.min(clean, currentSubtotal));
  }, []);

  const removeScan = useCallback((barcode: string) => {
    const next = scansRef.current.filter(
      (scan) => scan.barcode !== barcode,
    );
    scansRef.current = next;
    setScans(next);
  }, []);

  const removeLastProductScan = useCallback((productId: string) => {
    const next = [...scansRef.current];
    for (let index = next.length - 1; index >= 0; index -= 1) {
      if (next[index].productId === productId) {
        next.splice(index, 1);
        break;
      }
    }
    scansRef.current = next;
    setScans(next);
  }, []);

  const clearScans = useCallback(() => {
    scansRef.current = [];
    setScans([]);
    setCheckoutError(null);
    setReceipt(null);
    setDiscountState(0);
    try {
      window.localStorage.removeItem(MARKET_POS_SCANS_KEY);
    } catch {
      // ignore
    }
  }, []);

  const checkout = useCallback(async (): Promise<MarketPosReceipt | null> => {
    // Never sell a label whose background verification has not settled:
    // it may turn out sold, duplicated, or unknown.
    if (scans.some((scan) => scan.pending)) {
      setCheckoutError(
        "Wait for the last scan to finish verifying, then try again.",
      );
      return null;
    }
    if (scans.length === 0) {
      setCheckoutError("Scan at least one barcode before confirming payment.");
      return null;
    }

    const barcodes = Array.from(new Set(scans.map((scan) => scan.barcode)));
    const idempotencyKey =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `market-pos-${crypto.randomUUID()}`
        : `market-pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    setCheckingOut(true);
    setCheckoutError(null);

    try {
      const result = await submitCheckout({
        barcodes,
        paymentMethod,
        discount: discount > 0 ? discount : undefined,
        customerFullName: "Walk-in Customer",
        idempotencyKey,
      });

      const newReceipt: MarketPosReceipt = {
        saleId: result.sale.id,
        controlNumber: result.sale.controlNumber,
        customerFullName: result.sale.customerFullName,
        customerEmail: result.sale.customerEmail,
        subtotal: result.sale.subtotal,
        discount: result.sale.discount,
        grandTotal: result.sale.grandTotal,
        items: scans.map((scan) => ({
          productName: scan.productName,
          quantity: Math.max(1, Math.ceil(scan.quantityMultiplier)),
          price: scan.unitPrice,
          total: scan.price,
        })),
        paymentMethod: result.sale.paymentMethod,
        createdAt: result.sale.createdAt,
      };

      setReceipt(newReceipt);
      try {
        window.localStorage.setItem(
          MARKET_POS_RECEIPT_KEY,
          JSON.stringify(newReceipt),
        );
        // Keep the shared receipt page working for the market POS too.
        window.localStorage.setItem("ss_receipt", JSON.stringify(newReceipt));
      } catch {
        // ignore
      }

      scansRef.current = [];
      setScans([]);
      setDiscountState(0);
      try {
        window.localStorage.removeItem(MARKET_POS_SCANS_KEY);
      } catch {
        // ignore
      }
      return newReceipt;
    } catch (error) {
      // Online-only checkout: a sale is never queued or faked locally.
      // Keep the scans intact so the cashier can retry once the connection
      // or server is back.
      setCheckoutError(
        error instanceof ApiError
          ? error.message
          : "No connection to the server. Check your internet and try again — your scanned cart is preserved.",
      );
      return null;
    } finally {
      setCheckingOut(false);
    }
  }, [paymentMethod, scans, discount]);

  return {
    scans,
    groups,
    paymentMethod,
    setPaymentMethod,
    checkingOut,
    checkoutError,
    setCheckoutError,
    receipt,
    itemCount,
    baseUnitCount,
    subtotal,
    grandTotal,
    discount,
    setDiscount,
    hasBarcode,
    hasPendingVerifications: pendingCount > 0,
    pendingCount,
    isPendingScan,
    addProvisionalScan,
    settleScan,
    addScan,
    removeScan,
    removeLastProductScan,
    clearScans,
    checkout,
  };
}
