// Offline POS queue: sales that cannot reach the server (no connection
// or server unavailable) are persisted in localStorage and synced in
// order when connectivity returns. Each queued sale reuses its original
// idempotency key, so retrying after a lost response cannot double-sell.

import {
  ApiError,
  submitCheckout,
  type CheckoutPayload,
} from "@/lib/api";

export const OFFLINE_QUEUE_KEY = "sz_offline_sales_queue";
export const OFFLINE_QUEUE_CHANGE_EVENT = "sz-offline-queue-change";

/** Receipt data captured at sale time so an offline sale still prints. */
export interface OfflineSaleReceiptMeta {
  items: Array<{
    productName: string;
    quantity: number;
    price: number;
    total: number;
  }>;
  subtotal: number;
  discount: number;
  grandTotal: number;
  paymentMethod: string;
  customerFullName: string;
  customerEmail: string;
  createdAt: string;
}

export interface QueuedOfflineSale {
  /** Stable id — the checkout idempotency key, reused on every retry. */
  id: string;
  queuedAt: string;
  attempts: number;
  lastError: string | null;
  payload: CheckoutPayload;
  receipt: OfflineSaleReceiptMeta;
}

function notifyChange(): void {
  try {
    window.dispatchEvent(new Event(OFFLINE_QUEUE_CHANGE_EVENT));
  } catch {
    // Non-browser environment — nothing to notify.
  }
}

export function listQueuedOfflineSales(): QueuedOfflineSale[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is QueuedOfflineSale =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as QueuedOfflineSale).id === "string" &&
        typeof (entry as QueuedOfflineSale).payload === "object",
    );
  } catch {
    return [];
  }
}

function saveQueue(queue: QueuedOfflineSale[]): void {
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Storage unavailable — the in-memory caller still gets the entry.
  }
  notifyChange();
}

/** Persist a sale for later sync. Returns the queued entry (stable id). */
export function enqueueOfflineSale(
  payload: CheckoutPayload,
  receipt: OfflineSaleReceiptMeta,
): QueuedOfflineSale {
  const id =
    payload.idempotencyKey ??
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `offline-${crypto.randomUUID()}`
      : `offline-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const entry: QueuedOfflineSale = {
    id,
    queuedAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
    payload: { ...payload, idempotencyKey: id },
    receipt,
  };
  saveQueue([...listQueuedOfflineSales(), entry]);
  return entry;
}

/**
 * Queue-worthy failures are transport problems (no response at all) and
 * server 5xx responses (the idempotency key makes the retry safe).
 * Client 4xx errors are real rejections and must surface immediately.
 */
export function isQueueableCheckoutError(error: unknown): boolean {
  if (error instanceof ApiError) return error.status >= 500;
  return true;
}

let syncInFlight: Promise<{ synced: number; remaining: number }> | null =
  null;

/**
 * Replay queued sales FIFO. Stops at the first failure (recording the
 * attempt) so sales always sync in the order they were taken.
 */
export function syncOfflineSales(
  submit: (
    payload: CheckoutPayload,
  ) => Promise<unknown> = submitCheckout,
): Promise<{ synced: number; remaining: number }> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    let synced = 0;
    for (;;) {
      const queue = listQueuedOfflineSales();
      const head = queue[0];
      if (!head) break;
      try {
        await submit(head.payload);
        synced += 1;
        saveQueue(queue.filter((entry) => entry.id !== head.id));
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Sync failed.";
        saveQueue(
          queue.map((entry) =>
            entry.id === head.id
              ? { ...entry, attempts: entry.attempts + 1, lastError: message }
              : entry,
          ),
        );
        break;
      }
    }
    return { synced, remaining: listQueuedOfflineSales().length };
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}
