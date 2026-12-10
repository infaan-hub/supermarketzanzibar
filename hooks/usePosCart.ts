// Shared POS cart state.
//
// Persisted to localStorage so /pos, /shopping-cart, and the header badge
// stay in sync across navigations. Uses authenticated `submitCheckout()`.

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  lookupBarcode,
  submitCheckout,
  type CheckoutPayload,
} from "@/lib/api";

export interface CartItem {
  key: string;
  productId: string;
  productName: string;
  price: number;
  quantity: number;
  quantityMultiplier: number;
  unitId: string | null;
  barcode?: string | null;
  /** Provisional optimistic line: decoded instantly, background
   *  verification still running. Excluded from checkout until settled. */
  pending?: boolean;
}

export interface PosProduct {
  id: string;
  name: string;
  price: number | string;
  barcode?: string | null;
}

export interface CustomerForm {
  fullName: string;
  email: string;
  phone: string;
  address: string;
}

export interface Receipt {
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

export const CART_KEY = "ss_pos_cart";
export const CART_CHANGE_EVENT = "sz-cart-change";
export const POS_LOG_KEY = "sz_pos_product_log";
const CUSTOMER_KEY = "ss_pos_customer";
const PAYMENT_KEY = "ss_pos_payment";
const DISCOUNT_KEY = "ss_pos_discount";

export interface PosProductLogEntry {
  id: string;
  productId: string;
  productName: string;
  barcode: string | null;
  price: number;
  quantity: number;
  source: "card_tap" | "barcode_scan" | "checkout" | "product_deleted";
  timestamp: string;
}

const EMPTY_CUSTOMER: CustomerForm = {
  fullName: "",
  email: "",
  phone: "",
  address: "",
};

function playBeep() {
  if (typeof window === "undefined") return;
  try {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextCtor) return;
    const context = new AudioContextCtor();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.18, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.14);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.14);
    oscillator.onended = () => {
      context.close().catch(() => undefined);
    };
  } catch {
    // Audio is progressive enhancement; ignore errors.
  }
}

function formatMultiplier(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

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

export function readCartItemCount(): number {
  const items = readJson<CartItem[]>(CART_KEY, []);
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

export function usePosCart() {
  const [cart, setCart] = useState<CartItem[]>(() =>
    // Lines persisted while still verifying were never confirmed; drop
    // them on reload so an unverified scan can never reach checkout.
    readJson<CartItem[]>(CART_KEY, []).filter((item) => !item.pending),
  );
  // Synchronous mirror so concurrent background verifications always see
  // the latest cart (including just-added provisional lines).
  const cartRef = useRef<CartItem[] | null>(null);
  if (cartRef.current === null) cartRef.current = cart;
  const verifyingRef = useRef<Set<string>>(new Set());
  const [verifyingCount, setVerifyingCount] = useState(0);
  const [customer, setCustomer] = useState<CustomerForm>(() =>
    readJson(CUSTOMER_KEY, EMPTY_CUSTOMER),
  );
  const [paymentMethod, setPaymentMethod] = useState<
    "cash" | "mobile_money" | "card" | "bank_transfer"
  >(() => readJson(PAYMENT_KEY, "cash"));
  const [discountInput, setDiscountInput] = useState<string>(() =>
    readJson(DISCOUNT_KEY, ""),
  );
  const [checkingOut, setCheckingOut] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanSuccess, setScanSuccess] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanValue, setScanValue] = useState("");
  const [posLog, setPosLog] = useState<PosProductLogEntry[]>(() =>
    readJson(POS_LOG_KEY, []),
  );

  const appendPosLog = useCallback(
    (entry: Omit<PosProductLogEntry, "id" | "timestamp">) => {
      const item: PosProductLogEntry = {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
      };
      setPosLog((prev) => {
        const next = [item, ...prev].slice(0, 120);
        try {
          window.localStorage.setItem(POS_LOG_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [],
  );

  const scanInputRef = useRef<HTMLInputElement>(null);

  // Record product deletions into the live POS log (source: product_deleted) so
  // managers deleting a product from product management also see it in the POS Log.
  useEffect(() => {
    const handleProductDeleted = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          productId?: string;
          productName?: string;
          barcode?: string | null;
          price?: number;
        }>
      ).detail;
      if (!detail?.productId) return;
      appendPosLog({
        productId: detail.productId,
        productName: detail.productName ?? "Deleted Product",
        barcode: detail.barcode ?? null,
        price: Number(detail.price ?? 0),
        quantity: 1,
        source: "product_deleted",
      });
    };
    window.addEventListener("sz:pos-product-deleted", handleProductDeleted);
    return () =>
      window.removeEventListener("sz:pos-product-deleted", handleProductDeleted);
  }, [appendPosLog]);

  useEffect(() => {
    cartRef.current = cart;
    try {
      window.localStorage.setItem(CART_KEY, JSON.stringify(cart));
      window.dispatchEvent(new Event(CART_CHANGE_EVENT));
    } catch {
      // ignore
    }
  }, [cart]);

  const beginVerification = useCallback((barcode: string) => {
    verifyingRef.current.add(barcode);
    setVerifyingCount(verifyingRef.current.size);
    setScanning(true);
  }, []);

  const endVerification = useCallback((barcode: string) => {
    verifyingRef.current.delete(barcode);
    setVerifyingCount(verifyingRef.current.size);
    if (verifyingRef.current.size === 0) setScanning(false);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOMER_KEY, JSON.stringify(customer));
    } catch {
      // ignore
    }
  }, [customer]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PAYMENT_KEY, JSON.stringify(paymentMethod));
    } catch {
      // ignore
    }
  }, [paymentMethod]);

  useEffect(() => {
    try {
      window.localStorage.setItem(DISCOUNT_KEY, JSON.stringify(discountInput));
    } catch {
      // ignore
    }
  }, [discountInput]);

  const subtotal = cart
    .filter((item) => !item.pending)
    .reduce((sum, item) => sum + item.price * item.quantity, 0);
  const parsedDiscount = Math.max(0, Number(discountInput) || 0);
  const discount = Math.min(parsedDiscount, subtotal);
  const grandTotal = Math.max(0, subtotal - discount);
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const addCartLine = useCallback((line: Omit<CartItem, "key" | "quantity" | "pending">) => {
    const key = `${line.productId}:${line.unitId ?? "each"}`;
    const prev = cartRef.current ?? [];
    const existing = prev.find((i) => i.key === key && !i.pending);
    const next = existing
      ? prev.map((i) =>
          i.key === key && !i.pending ? { ...i, quantity: i.quantity + 1 } : i,
        )
      : [...prev, { ...line, key, quantity: 1 }];
    cartRef.current = next;
    setCart(next);
  }, []);

  const addToCart = useCallback(
    (product: PosProduct) => {
      const numericPrice =
        typeof product.price === "string" ? Number(product.price) : product.price;
      addCartLine({
        productId: product.id,
        productName: product.name,
        price: numericPrice,
        quantityMultiplier: 1,
        unitId: null,
        barcode: product.barcode ?? null,
      });
      appendPosLog({
        productId: product.id,
        productName: product.name,
        barcode: product.barcode ?? null,
        price: numericPrice,
        quantity: 1,
        source: "card_tap",
      });
      setScanError(null);
      setScanSuccess(`Added ${product.name} to cart.`);
    },
    [addCartLine, appendPosLog],
  );

  const removeFromCart = useCallback((key: string) => {
    const next = (cartRef.current ?? []).filter((i) => i.key !== key);
    cartRef.current = next;
    setCart(next);
  }, []);

  const adjustQuantity = useCallback((key: string, delta: number) => {
    const next = (cartRef.current ?? [])
      .map((i) =>
        i.key === key ? { ...i, quantity: Math.max(0, i.quantity + delta) } : i,
      )
      .filter((i) => i.quantity > 0);
    cartRef.current = next;
    setCart(next);
  }, []);

  const clearCart = useCallback(() => {
    cartRef.current = [];
    setCart([]);
    setDiscountInput("");
    setCheckoutError(null);
    setReceipt(null);
    try {
      window.localStorage.removeItem(CART_KEY);
      window.localStorage.removeItem(DISCOUNT_KEY);
      window.dispatchEvent(new Event(CART_CHANGE_EVENT));
    } catch {
      // ignore
    }
  }, []);

  /**
   * Optimistically add a just-decoded barcode before verification finishes.
   * When the product is already in the loaded catalogue its name/price show
   * instantly; otherwise the chip shows the barcode until the lookup settles.
   * Returns false when this barcode is already verifying.
   */
  const addProvisionalBarcode = useCallback(
    (rawBarcode: string, localProduct?: PosProduct | null): boolean => {
      const barcode = rawBarcode.trim();
      if (!barcode || checkingOut) return false;
      const current = cartRef.current ?? [];
      if (
        verifyingRef.current.has(barcode) ||
        current.some((item) => item.pending && item.barcode === barcode)
      ) {
        return false;
      }
      const line: CartItem = localProduct
        ? {
            key: `pending:${barcode}`,
            productId: localProduct.id,
            productName: localProduct.name,
            price:
              typeof localProduct.price === "string"
                ? Number(localProduct.price)
                : localProduct.price,
            quantity: 1,
            quantityMultiplier: 1,
            unitId: null,
            barcode,
            pending: true,
          }
        : {
            key: `pending:${barcode}`,
            productId: "",
            productName: barcode,
            price: 0,
            quantity: 1,
            quantityMultiplier: 1,
            unitId: null,
            barcode,
            pending: true,
          };
      const next = [...current, line];
      cartRef.current = next;
      setCart(next);
      setScanError(null);
      setScanSuccess(`Verifying ${barcode}…`);
      return true;
    },
    [checkingOut],
  );

  const removePendingLine = useCallback((barcode: string) => {
    const next = (cartRef.current ?? []).filter(
      (item) => !(item.pending && item.barcode === barcode),
    );
    cartRef.current = next;
    setCart(next);
  }, []);

  /**
   * Verify a barcode in the background and settle its cart line. Manual /
   * wedge scans call this directly (beep on settle); camera scans call it
   * after the optimistic add (beep:false — the scanner already beeped).
   * On any failure the provisional line is rolled back.
   */
  const addBarcodeToCart = useCallback(
    async (
      rawBarcode: string,
      options?: { beep?: boolean },
    ): Promise<boolean> => {
      const barcode = rawBarcode.trim();
      if (!barcode || checkingOut) return false;
      if (verifyingRef.current.has(barcode)) return false;

      beginVerification(barcode);
      setScanError(null);
      if (!cartRef.current?.some((i) => i.pending && i.barcode === barcode)) {
        setScanSuccess(null);
      }

      try {
        const result = await lookupBarcode(barcode);

        if (!result.inStock) {
          removePendingLine(barcode);
          setScanError(
            `${result.product.name} is out of stock (${result.stock} base units).`,
          );
          return false;
        }

        // Units already held, excluding this scan's provisional line.
        const unitsAlreadyInCart = (cartRef.current ?? [])
          .filter(
            (item) =>
              item.productId === result.product.id &&
              !(item.pending && item.barcode === barcode),
          )
          .reduce((sum, item) => sum + item.quantity * item.quantityMultiplier, 0);

        if (unitsAlreadyInCart + result.packaging.quantityMultiplier > result.stock) {
          removePendingLine(barcode);
          setScanError(
            `Only ${result.stock} base units of ${result.product.name} are in stock.`,
          );
          return false;
        }

        const settledLine: Omit<CartItem, "key" | "quantity" | "pending"> = {
          productId: result.product.id,
          productName: result.product.name,
          price: Number(result.price),
          quantityMultiplier: result.packaging.quantityMultiplier,
          unitId:
            result.packaging.unitId === "each" ? null : result.packaging.unitId,
          barcode: result.barcode,
        };

        const pendingKey = `pending:${barcode}`;
        const current = cartRef.current ?? [];
        if (current.some((item) => item.pending && item.barcode === barcode)) {
          // Settle the provisional line: merge into the settled line for
          // this product/pack when one exists, else convert in place.
          const settledKey = `${settledLine.productId}:${settledLine.unitId ?? "each"}`;
          const hasSettled = current.some(
            (item) => item.key === settledKey && !item.pending,
          );
          let next = current.filter((item) => item.key !== pendingKey);
          if (hasSettled) {
            next = next.map((item) =>
              item.key === settledKey && !item.pending
                ? { ...item, quantity: item.quantity + 1 }
                : item,
            );
          } else {
            next = [...next, { ...settledLine, key: settledKey, quantity: 1 }];
          }
          cartRef.current = next;
          setCart(next);
        } else {
          addCartLine(settledLine);
        }

        appendPosLog({
          productId: result.product.id,
          productName: result.product.name,
          barcode: result.barcode,
          price: Number(result.price),
          quantity: result.packaging.quantityMultiplier,
          source: "barcode_scan",
        });

        const pack =
          result.packaging.quantityMultiplier > 1
            ? ` (${result.packaging.unitId} × ${formatMultiplier(result.packaging.quantityMultiplier)})`
            : "";

        setScanSuccess(`Added ${result.product.name}${pack}.`);
        if (options?.beep !== false) playBeep();
        return true;
      } catch (err) {
        removePendingLine(barcode);
        setScanError(err instanceof Error ? err.message : "Barcode lookup failed.");
        return false;
      } finally {
        endVerification(barcode);
      }
    },
    [
      addCartLine,
      appendPosLog,
      beginVerification,
      checkingOut,
      endVerification,
      removePendingLine,
    ],
  );

  const handleScan = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const added = await addBarcodeToCart(scanValue);
    if (added) {
      setScanValue("");
      requestAnimationFrame(() => scanInputRef.current?.focus());
    }
  };

  const handleCheckout = async (): Promise<Receipt | null> => {
    // Never sell a scan whose background verification has not settled.
    if (
      verifyingRef.current.size > 0 ||
      (cartRef.current ?? []).some((item) => item.pending)
    ) {
      setCheckoutError(
        "Wait for the last scan to finish verifying, then try again.",
      );
      return null;
    }
    if (cart.length === 0) {
      setCheckoutError("Add at least one item before checkout.");
      return null;
    }

    const cartSnapshot = cart;
    const idempotencyKey =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `pos-${crypto.randomUUID()}`
        : `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setCheckingOut(true);
    setCheckoutError(null);

    const payload: CheckoutPayload = {
      items: cartSnapshot.map((i) => ({
        productId: i.productId,
        quantity: i.quantity * i.quantityMultiplier,
        price: Number((i.price / i.quantityMultiplier).toFixed(2)),
      })),
      customerFullName: customer.fullName.trim() || "Walk-in Customer",
      customerEmail: customer.email.trim() || undefined,
      customerPhone: customer.phone.trim() || undefined,
      customerAddress: customer.address.trim() || undefined,
      paymentMethod,
      discount,
      idempotencyKey,
    };

    try {
      const result = await submitCheckout(payload);

      const newReceipt: Receipt = {
        saleId: result.sale.id,
        controlNumber: result.sale.controlNumber,
        customerFullName: result.sale.customerFullName,
        customerEmail: result.sale.customerEmail,
        subtotal: result.sale.subtotal,
        discount: result.sale.discount,
        grandTotal: result.sale.grandTotal,
        items: cartSnapshot.map((i) => ({
          productName: i.unitId ? `${i.productName} (${i.unitId})` : i.productName,
          quantity: i.quantity,
          price: i.price,
          total: i.price * i.quantity,
        })),
        paymentMethod: result.sale.paymentMethod,
        createdAt: result.sale.createdAt,
      };

      setReceipt(newReceipt);
      try {
        window.localStorage.setItem("ss_receipt", JSON.stringify(newReceipt));
      } catch {
        // ignore
      }

      for (const line of cartSnapshot) {
        appendPosLog({
          productId: line.productId,
          productName: line.productName,
          barcode: line.barcode ?? null,
          price: line.price,
          quantity: line.quantity,
          source: "checkout",
        });
      }

      cartRef.current = [];
      setCart([]);
      setCustomer(EMPTY_CUSTOMER);
      setDiscountInput("");
      setScanValue("");
      setScanError(null);
      setScanSuccess(null);
      return newReceipt;
    } catch (err) {
      // Online-only checkout: a sale is never queued or faked locally.
      // Keep the cart intact so the cashier can retry once the connection
      // or server is back.
      setCheckoutError(
        err instanceof ApiError
          ? err.message
          : "No connection to the server. Check your internet and try checkout again — your cart is preserved.",
      );
      return null;
    } finally {
      setCheckingOut(false);
    }
  };

  return {
    cart,
    setCart,
    posLog,
    itemCount,
    customer,
    setCustomer,
    paymentMethod,
    setPaymentMethod,
    discountInput,
    setDiscountInput,
    discount,
    checkingOut,
    receipt,
    setReceipt,
    checkoutError,
    scanError,
    setScanError,
    scanSuccess,
    setScanSuccess,
    scanning,
    hasPendingVerifications:
      verifyingCount > 0 || cart.some((item) => item.pending),
    pendingCount: verifyingCount,
    scanInputRef,
    scanValue,
    setScanValue,
    handleScan,
    subtotal,
    grandTotal,
    addCartLine,
    addToCart,
    removeFromCart,
    adjustQuantity,
    clearCart,
    addProvisionalBarcode,
    addBarcodeToCart,
    handleCheckout,
    formatMultiplier,
  };
}
