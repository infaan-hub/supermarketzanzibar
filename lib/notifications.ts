// Persisted per-user notifications for the header bell.
//
// Business events create rows here (stock levels, pending payments, account
// and supermarket administration, security); the /api/notifications routes
// serve them to the signed-in recipient. Creation is best-effort: failures
// (including a database where the notification table is not migrated yet)
// are logged and swallowed so a notification can never break the underlying
// business transaction, mirroring recordAuditLog.

import { Prisma } from "@prisma/client";
import { prisma, runUnrestricted } from "@/lib/db";
import { sendPushToUser } from "@/lib/push";
import { LOW_STOCK_THRESHOLD } from "@/lib/inventory";
import { formatBusinessDate, formatBusinessDateTime } from "@/lib/format";
import {
  effectiveSubscriptionEnd,
  subscriptionNotice,
  subscriptionNoticeDedupeKey,
} from "@/lib/subscription";
import { normalizeRole } from "@/lib/auth/roles";
import {
  addZonedDays,
  startOfZonedDay,
  startOfZonedWeek,
} from "@/lib/timezone";

export type NotificationSeverity = "critical" | "warning" | "info" | "success";

export interface NotificationInput {
  recipientId: bigint;
  supermarketId?: bigint | null;
  type: string;
  severity?: NotificationSeverity;
  title: string;
  body?: string;
  linkPath?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  dedupeKey?: string | null;
  /** When true, an existing row with the dedupe key suppresses creation even
   * after it has been read (used by the overdue-payment sweep). */
  dedupeOnce?: boolean;
}

function isMissingNotificationTable(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2021" || error.code === "P2022")
  );
}

/** Create one notification row. Duplicate unread dedupe keys are skipped.
 * Returns the number of devices the Web Push was delivered to. */
export async function createNotification(
  input: NotificationInput,
): Promise<number> {
  try {
    if (input.dedupeKey) {
      const existing = await prisma.notification.findFirst({
        where: {
          recipientId: input.recipientId,
          dedupeKey: input.dedupeKey,
          ...(input.dedupeOnce ? {} : { isRead: false }),
        },
        select: { id: true },
      });
      if (existing) return 0;
    }
    await prisma.notification.create({
      data: {
        recipientId: input.recipientId,
        supermarketId: input.supermarketId ?? null,
        type: input.type,
        severity: input.severity ?? "info",
        title: input.title.slice(0, 160),
        body: (input.body ?? "").slice(0, 500),
        linkPath: input.linkPath ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        dedupeKey: input.dedupeKey ?? null,
      },
    });

    // Mirror to the recipient's devices via Web Push (no-op unless VAPID
    // is configured). Bounded by the push timeout in lib/push.ts.
    return await sendPushToUser(input.recipientId, {
      title: input.title,
      body: input.body ?? "",
      url: input.linkPath ?? "/",
    }).catch(() => 0);
  } catch (error) {
    if (isMissingNotificationTable(error)) return 0;
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return 0; // concurrent duplicate suppressed by the unique dedupe key
    }
    console.error("Notification write failed:", error);
    return 0;
  }
}

type NotificationPayload = Omit<NotificationInput, "recipientId"> & {
  dedupeKeyBase?: string | null;
};

/** Create the same notification for several recipients (deduped per user).
 * Returns the total number of device pushes delivered. */
export async function notifyUsers(
  recipientIds: readonly bigint[],
  payload: NotificationPayload,
): Promise<number> {
  const unique = [...new Set(recipientIds.map((id) => id.toString()))].map(
    (id) => BigInt(id),
  );
  const results = await Promise.all(
    unique.map((recipientId) =>
      createNotification({
        ...payload,
        recipientId,
        dedupeKey: payload.dedupeKeyBase
          ? `${payload.dedupeKeyBase}:${recipientId.toString()}`
          : payload.dedupeKey ?? null,
      }),
    ),
  );
  return results.reduce((sum, delivered) => sum + delivered, 0);
}

/** Notify every active administrator (optionally excluding the actor). */
export async function notifyAdmins(
  payload: NotificationPayload & { excludeUserId?: bigint | null },
): Promise<void> {
  try {
    // Admin recipients are platform-wide, not store-scoped. Run this fan-out
    // on the owner connection so store staff can still alert administrators
    // without a policy that would expose other stores' user rows.
    await runUnrestricted(async () => {
      const admins = await prisma.user.findMany({
        where: {
          role: "admin",
          isActive: true,
          ...(payload.excludeUserId
            ? { id: { not: payload.excludeUserId } }
            : {}),
        },
        select: { id: true },
      });
      await notifyUsers(
        admins.map((admin) => admin.id),
        payload,
      );
    });
  } catch (error) {
    if (!isMissingNotificationTable(error)) {
      console.error("Admin notification dispatch failed:", error);
    }
  }
}

/**
 * Notify active users with the given roles assigned to one supermarket
 * (strict per-supermarket isolation). `supermarketId: null` notifies nobody.
 */
export async function notifySupermarketUsers(
  supermarketId: bigint | null | undefined,
  roles: readonly string[],
  payload: NotificationPayload & { excludeUserId?: bigint | null },
): Promise<void> {
  if (!supermarketId) return;
  try {
    const users = await prisma.user.findMany({
      where: {
        supermarketId,
        role: { in: [...roles] },
        isActive: true,
        ...(payload.excludeUserId ? { id: { not: payload.excludeUserId } } : {}),
      },
      select: { id: true },
    });
    await notifyUsers(
      users.map((user) => user.id),
      { ...payload, supermarketId },
    );
  } catch (error) {
    if (!isMissingNotificationTable(error)) {
      console.error("Supermarket notification dispatch failed:", error);
    }
  }
}

export interface StockCrossing {
  type: "OUT_OF_STOCK" | "LOW_STOCK";
  severity: NotificationSeverity;
  title: string;
}

/**
 * Classify a quantity change for notification purposes. Fires only on the
 * crossing into out-of-stock (new quantity 0) or into low stock (new
 * quantity at/below the threshold from above it), so repeated sales while
 * already low do not spam recipients.
 */
export function stockCrossing(
  previousQuantity: number,
  newQuantity: number,
  threshold: number = LOW_STOCK_THRESHOLD,
): StockCrossing | null {
  if (newQuantity <= 0 && previousQuantity > 0) {
    return {
      type: "OUT_OF_STOCK",
      severity: "critical",
      title: "Product out of stock",
    };
  }
  if (
    newQuantity > 0 &&
    newQuantity <= threshold &&
    previousQuantity > threshold
  ) {
    return {
      type: "LOW_STOCK",
      severity: "warning",
      title: "Low stock",
    };
  }
  return null;
}

// Per-process throttle for the lazy inbox sweeps below: every
// GET /api/notifications (and sign-in) would otherwise re-run several
// aggregate queries per bell open. Within one server instance a sweep per
// user runs at most every 10 minutes; cold instances and the daily cron
// still run them.
const SWEEP_THROTTLE_MS = 10 * 60 * 1000;
const lastSweepRunAt = new Map<string, number>();

function shouldRunSweep(kind: string, userId: bigint): boolean {
  const key = `${kind}:${userId.toString()}`;
  const now = Date.now();
  const last = lastSweepRunAt.get(key);
  if (last !== undefined && now - last < SWEEP_THROTTLE_MS) return false;
  lastSweepRunAt.set(key, now);
  return true;
}

/**
 * Notify a supermarket's managers and marketmasters when a product's stock
 * crosses into low/out-of-stock due to a decrease.
 */
export async function notifyStockLevelCrossing(params: {
  productId: bigint;
  productName: string;
  supermarketId: bigint | null;
  previousQuantity: number;
  newQuantity: number;
  excludeUserId?: bigint | null;
  linkPath?: string;
}): Promise<void> {
  const crossing = stockCrossing(
    params.previousQuantity,
    params.newQuantity,
  );
  if (!crossing) return;
  const body =
    crossing.type === "OUT_OF_STOCK"
      ? `"${params.productName}" has reached 0 units.`
      : `"${params.productName}" is at ${params.newQuantity} units (low-stock threshold ${LOW_STOCK_THRESHOLD}).`;
  await notifySupermarketUsers(params.supermarketId, ["manager", "marketmaster"], {
    type: crossing.type,
    severity: crossing.severity,
    title: crossing.title,
    body,
    linkPath: params.linkPath ?? `/products/${params.productId.toString()}`,
    entityType: "PRODUCT",
    entityId: params.productId.toString(),
    supermarketId: params.supermarketId,
    dedupeKeyBase: `${crossing.type}:${params.productId.toString()}`,
    excludeUserId: params.excludeUserId ?? null,
  });
}

/**
 * Notify a supermarket's managers that stock was added to one of its
 * products. Fires for every stock-in entry point (add-stock, adjustments,
 * barcode terminal, product creation opening stock handled separately)
 * regardless of who performed it — manager, marketmaster, or admin; the
 * actor themselves is excluded (their own actions confirm via toast).
 */
export async function notifyManagersStockAdded(params: {
  productId: bigint;
  productName: string;
  supermarketId: bigint | null;
  quantityAdded: number;
  newQuantity: number;
  actorId: bigint;
  actorName: string;
}): Promise<void> {
  if (!params.supermarketId || params.quantityAdded <= 0) return;
  await notifySupermarketUsers(params.supermarketId, ["manager"], {
    type: "STOCK_ADDED",
    severity: "info",
    title: "Stock added",
    body: `${params.actorName} added ${params.quantityAdded} unit(s) of "${params.productName}" (now ${params.newQuantity}).`,
    linkPath: `/products/${params.productId.toString()}`,
    entityType: "PRODUCT",
    entityId: params.productId.toString(),
    excludeUserId: params.actorId,
  }).catch(() => undefined);
}

/** Repeated sign-in failures that trigger an administrator alert. */
export const FAILED_LOGIN_THRESHOLD = 5;
export const FAILED_LOGIN_WINDOW_MS = 10 * 60 * 1000;

const failedLoginAttempts = new Map<string, number[]>();

/**
 * Record a failed sign-in attempt for an identifier (username/email as
 * typed). Returns true exactly when the threshold is reached within the
 * window — the caller should then alert administrators; the counter resets
 * so the next burst alerts again.
 */
export function recordFailedLoginAttempt(
  identifier: string,
  now: number = Date.now(),
): boolean {
  const key = identifier.trim().toLowerCase();
  if (!key) return false;
  const recent = (failedLoginAttempts.get(key) ?? []).filter(
    (timestamp) => now - timestamp < FAILED_LOGIN_WINDOW_MS,
  );
  recent.push(now);
  if (recent.length >= FAILED_LOGIN_THRESHOLD) {
    failedLoginAttempts.delete(key);
    return true;
  }
  failedLoginAttempts.set(key, recent);
  return false;
}

export function clearFailedLoginAttempts(identifier: string): void {
  failedLoginAttempts.delete(identifier.trim().toLowerCase());
}

/** Notifications are automatically removed from the inbox after this long. */
export const NOTIFICATION_TTL_MS = 72 * 60 * 60 * 1000;

/** Delete the recipient's notifications older than the 72-hour inbox TTL. */
export async function deleteExpiredNotifications(
  recipientId: bigint,
): Promise<void> {
  try {
    await prisma.notification.deleteMany({
      where: {
        recipientId,
        createdAt: { lt: new Date(Date.now() - NOTIFICATION_TTL_MS) },
      },
    });
  } catch (error) {
    if (!isMissingNotificationTable(error)) {
      console.error("Expired notification cleanup failed:", error);
    }
  }
}

/**
 * End-of-day escalation: payments still pending since before today
 * (business timezone) create a critical notification for the calling
 * manager/admin. Runs lazily from GET /api/notifications; dedupe keys keep
 * it to one unread row per sale per recipient.
 */
export async function sweepOverduePendingPayments(user: {
  id: bigint;
  role: string;
  supermarketId: bigint | null;
}): Promise<void> {
  const role = normalizeRole(user.role);
  if (role !== "manager" && role !== "admin") return;
  if (!shouldRunSweep("overdue-payments", user.id)) return;

  try {
    const dayStart = startOfZonedDay(new Date());
    const scopeWhere: Prisma.SaleWhereInput =
      role === "admin"
        ? {}
        : user.supermarketId
          ? {
              OR: [
                { user: { is: { supermarketId: user.supermarketId } } },
                {
                  items: {
                    some: {
                      product: { supermarketId: user.supermarketId },
                    },
                  },
                },
              ],
            }
          : { id: { in: [] } };

    const overdue = await prisma.sale.findMany({
      where: {
        status: { not: "cancelled" },
        createdAt: { lt: dayStart },
        payment: { is: { status: "pending" } },
        ...scopeWhere,
      },
      select: {
        id: true,
        finalAmount: true,
        user: { select: { supermarketId: true } },
        items: {
          take: 1,
          select: { product: { select: { supermarketId: true } } },
        },
        payment: { select: { controlNumber: true } },
      },
      orderBy: { createdAt: "asc" },
      take: 50,
    });

    for (const sale of overdue) {
      const supermarketId =
        sale.user?.supermarketId ??
        sale.items[0]?.product?.supermarketId ??
        null;
      await createNotification({
        recipientId: user.id,
        supermarketId,
        type: "PENDING_PAYMENT_OVERDUE",
        severity: "critical",
        title: "Payment pending since yesterday",
        body: `Sale #${sale.id.toString()} (${sale.payment?.controlNumber ?? "no control number"}) for ${Number(sale.finalAmount).toLocaleString()} TZS is still awaiting confirmation.`,
        linkPath: "/payments",
        entityType: "SALE",
        entityId: sale.id.toString(),
        dedupeKey: `PENDING_PAYMENT_OVERDUE:${sale.id.toString()}:${user.id.toString()}`,
        dedupeOnce: true,
      });
    }
  } catch (error) {
    if (!isMissingNotificationTable(error)) {
      console.error("Overdue pending payment sweep failed:", error);
    }
  }
}

/**
 * Subscription expiry notices for a manager/marketmaster: one at 3 days
 * before access ends, one at 24 hours, and one once it has ended (the
 * ended row waits in their inbox for after renewal). Runs lazily from
 * GET /api/notifications and on successful sign-in; dedupe keys keep it
 * to one notice per threshold per effective end date.
 */
export async function sweepSubscriptionExpiry(user: {
  id: bigint;
  role: string;
  supermarketId: bigint | null;
}): Promise<void> {
  const role = normalizeRole(user.role);
  if (role !== "manager" && role !== "marketmaster") return;
  if (!user.supermarketId) return;
  if (!shouldRunSweep("subscription-expiry", user.id)) return;

  try {
    const supermarket = await prisma.supermarket.findUnique({
      where: { id: user.supermarketId },
      select: {
        id: true,
        name: true,
        subscriptionStartAt: true,
        subscriptionEndAt: true,
        subscriptionBonusDays: true,
      },
    });
    if (!supermarket) return;

    const notice = subscriptionNotice({
      startAt: supermarket.subscriptionStartAt,
      endAt: supermarket.subscriptionEndAt,
      bonusDays: supermarket.subscriptionBonusDays,
    });
    if (!notice) return;

    const ended = notice.threshold === "ENDED";
    const endsOn = formatBusinessDateTime(notice.effectiveEnd);
    const bonusNote =
      supermarket.subscriptionBonusDays > 0
        ? ` (including ${supermarket.subscriptionBonusDays} bonus day(s))`
        : "";

    await createNotification({
      recipientId: user.id,
      supermarketId: supermarket.id,
      type: ended ? "SUBSCRIPTION_ENDED" : "SUBSCRIPTION_EXPIRING",
      severity: ended ? "critical" : "warning",
      title: ended
        ? "Subscription ended"
        : notice.threshold === "24H"
          ? "Subscription ends in less than 24 hours"
          : "Subscription ends in 3 days",
      body: ended
        ? `Your ${supermarket.name} subscription ended on ${endsOn}. Contact your administrator to renew access.`
        : `Your ${supermarket.name} subscription ends on ${endsOn}${bonusNote}. Ask your administrator to renew before then.`,
      linkPath: `/login/${supermarket.id.toString()}`,
      entityType: "SUPERMARKET",
      entityId: supermarket.id.toString(),
      dedupeKey: subscriptionNoticeDedupeKey(
        supermarket.id,
        user.id,
        notice.effectiveEnd,
        notice.threshold,
      ),
      dedupeOnce: true,
    });
  } catch (error) {
    if (!isMissingNotificationTable(error)) {
      console.error("Subscription expiry sweep failed:", error);
    }
  }
}

/**
 * Previous-day sales digest for managers: yesterday's sale count,
 * confirmed revenue, top seller, and low-stock count, delivered to the
 * manager's inbox (and devices via Web Push) the next time they sign in
 * or open notifications. Deduped once per manager per supermarket-day.
 */
export async function sweepDailySalesDigest(user: {
  id: bigint;
  role: string;
  supermarketId: bigint | null;
}): Promise<void> {
  if (normalizeRole(user.role) !== "manager" || !user.supermarketId) return;
  if (!shouldRunSweep("daily-sales-digest", user.id)) return;

  try {
    const supermarketId = user.supermarketId;
    const todayStart = startOfZonedDay(new Date());
    const yesterdayStart = startOfZonedDay(
      new Date(todayStart.getTime() - 1000),
    );
    const saleScope = { user: { is: { supermarketId } } };

    const [salesCount, revenueAgg, topRows, lowStockCount, supermarket] =
      await Promise.all([
        prisma.sale.count({
          where: {
            createdAt: { gte: yesterdayStart, lt: todayStart },
            status: { not: "cancelled" },
            ...saleScope,
          },
        }),
        prisma.sale.aggregate({
          where: {
            createdAt: { gte: yesterdayStart, lt: todayStart },
            status: { not: "cancelled" },
            payment: { is: { status: "confirmed" } },
            ...saleScope,
          },
          _sum: { finalAmount: true },
        }),
        prisma.saleItem.groupBy({
          by: ["productId"],
          where: {
            sale: {
              createdAt: { gte: yesterdayStart, lt: todayStart },
              status: { not: "cancelled" },
              ...saleScope,
            },
          },
          _sum: { quantity: true },
          orderBy: { _sum: { quantity: "desc" } },
          take: 1,
        }),
        prisma.product.count({
          where: {
            supermarketId,
            isActive: true,
            quantity: { lte: LOW_STOCK_THRESHOLD },
          },
        }),
        prisma.supermarket.findUnique({
          where: { id: supermarketId },
          select: { name: true },
        }),
      ]);

    if (salesCount === 0) return;

    const revenue = revenueAgg._sum.finalAmount
      ? Number(revenueAgg._sum.finalAmount)
      : 0;
    let topText = "";
    const top = topRows[0];
    if (top) {
      const product = await prisma.product.findUnique({
        where: { id: top.productId },
        select: { name: true },
      });
      if (product) {
        topText = ` Top seller: ${product.name} (${top._sum.quantity ?? 0} sold).`;
      }
    }

    await createNotification({
      recipientId: user.id,
      supermarketId,
      type: "DAILY_SALES_DIGEST",
      severity: "info",
      title: "Yesterday's sales summary",
      body: `${supermarket?.name ?? "Your supermarket"} — ${formatBusinessDate(yesterdayStart)}: ${salesCount} sale(s), TZS ${revenue.toLocaleString()} confirmed.${topText} ${lowStockCount} product(s) at low-stock level.`,
      linkPath: "/manager",
      entityType: "SUPERMARKET",
      entityId: supermarketId.toString(),
      dedupeKey: `DAILY_SALES_DIGEST:${supermarketId.toString()}:${yesterdayStart.getTime()}:${user.id.toString()}`,
      dedupeOnce: true,
    });
  } catch (error) {
    if (!isMissingNotificationTable(error)) {
      console.error("Daily sales digest sweep failed:", error);
    }
  }
}

/** Discount share of the subtotal at/above which managers are alerted. */
export const LARGE_DISCOUNT_THRESHOLD_PCT = 20;

/**
 * Whether a sale's discount is large enough to alert managers: at least
 * {@link LARGE_DISCOUNT_THRESHOLD_PCT}% of the pre-discount subtotal.
 * Pure helper so the rule is unit-testable without the database.
 */
export function isLargeDiscount(
  subtotal: number,
  discount: number,
  thresholdPct: number = LARGE_DISCOUNT_THRESHOLD_PCT,
): boolean {
  if (!Number.isFinite(subtotal) || !Number.isFinite(discount)) return false;
  if (subtotal <= 0 || discount <= 0) return false;
  return (discount / subtotal) * 100 >= thresholdPct;
}

/**
 * Consolidated daily low-stock summary for a store's managers and
 * marketmasters: one row per person per day listing every active product
 * at/below the low-stock threshold (instead of a ping per crossing).
 * Runs lazily from sign-in/notifications and from the daily cron.
 */
export async function sweepDailyLowStockDigest(user: {
  id: bigint;
  role: string;
  supermarketId: bigint | null;
}): Promise<void> {
  const role = normalizeRole(user.role);
  if (role !== "manager" && role !== "marketmaster") return;
  if (!user.supermarketId) return;
  if (!shouldRunSweep("daily-low-stock", user.id)) return;

  try {
    const supermarketId = user.supermarketId;
    const dayStart = startOfZonedDay(new Date());
    const [products, supermarket] = await Promise.all([
      prisma.product.findMany({
        where: {
          supermarketId,
          isActive: true,
          quantity: { lte: LOW_STOCK_THRESHOLD },
        },
        select: { name: true, quantity: true },
        orderBy: [{ quantity: "asc" }, { name: "asc" }],
        take: 100,
      }),
      prisma.supermarket.findUnique({
        where: { id: supermarketId },
        select: { name: true },
      }),
    ]);
    if (products.length === 0) return;

    const outCount = products.filter((p) => p.quantity <= 0).length;
    const lowCount = products.length - outCount;
    const shown = products
      .slice(0, 5)
      .map((p) => `${p.name} (${p.quantity})`)
      .join(", ");
    const more = products.length > 5 ? `, +${products.length - 5} more` : "";

    await createNotification({
      recipientId: user.id,
      supermarketId,
      type: "DAILY_LOW_STOCK_DIGEST",
      severity: outCount > 0 ? "critical" : "warning",
      title: "Daily low-stock summary",
      body: `${supermarket?.name ?? "Your store"} — ${formatBusinessDate(dayStart)}: ${products.length} product(s) need restock (${outCount} out of stock, ${lowCount} low): ${shown}${more}.`,
      linkPath: "/products",
      entityType: "SUPERMARKET",
      entityId: supermarketId.toString(),
      dedupeKey: `DAILY_LOW_STOCK_DIGEST:${supermarketId.toString()}:${dayStart.getTime()}:${user.id.toString()}`,
      dedupeOnce: true,
    });
  } catch (error) {
    if (!isMissingNotificationTable(error)) {
      console.error("Daily low-stock digest sweep failed:", error);
    }
  }
}

/**
 * Alert administrators when a store's subscription has actually ended
 * (staff are told too, but admins are the ones who must renew it).
 * Deduped once per store per effective end date. Runs lazily from an
 * admin's sign-in/notifications list and from the daily cron.
 */
export async function sweepEndedSubscriptionAdminAlerts(user: {
  id: bigint;
  role: string;
}): Promise<void> {
  if (normalizeRole(user.role) !== "admin") return;

  try {
    const now = new Date();
    const stores = await prisma.supermarket.findMany({
      where: { subscriptionEndAt: { not: null } },
      select: {
        id: true,
        name: true,
        subscriptionEndAt: true,
        subscriptionBonusDays: true,
      },
    });
    for (const store of stores) {
      const effectiveEnd = effectiveSubscriptionEnd(
        store.subscriptionEndAt,
        store.subscriptionBonusDays,
      );
      if (!effectiveEnd || now.getTime() < effectiveEnd.getTime()) continue;
      await notifyAdmins({
        type: "SUBSCRIPTION_ENDED_ADMIN",
        severity: "critical",
        title: "Store subscription ended",
        body: `The "${store.name}" subscription ended on ${formatBusinessDateTime(effectiveEnd)}. Its managers and marketmasters cannot sign in until it is renewed.`,
        linkPath: `/admin/store/${store.id.toString()}`,
        entityType: "SUPERMARKET",
        entityId: store.id.toString(),
        supermarketId: store.id,
        dedupeKeyBase: `SUBSCRIPTION_ENDED_ADMIN:${store.id.toString()}:${effectiveEnd.getTime()}`,
        dedupeOnce: true,
      });
    }
  } catch (error) {
    if (!isMissingNotificationTable(error)) {
      console.error("Ended subscription admin alert sweep failed:", error);
    }
  }
}

/**
 * Weekly cross-store rollup for administrators, delivered on Mondays
 * (business timezone) summarizing the previous Mon–Sun week: sales and
 * confirmed revenue, ended subscriptions, locked accounts, and low
 * stock. Deduped once per admin per week. Runs lazily from an admin's
 * sign-in/notifications list and from the daily cron (which only acts
 * on Mondays).
 */
export async function sweepWeeklyAdminDigest(user: {
  id: bigint;
  role: string;
}): Promise<void> {
  if (normalizeRole(user.role) !== "admin") return;

  try {
    const now = new Date();
    const thisWeekStart = startOfZonedWeek(now);
    // Mondays only: today (business tz) must be the week start.
    if (startOfZonedDay(now).getTime() !== thisWeekStart.getTime()) return;
    const prevWeekStart = addZonedDays(thisWeekStart, -7);

    const range = { gte: prevWeekStart, lt: thisWeekStart };
    const [salesCount, revenueAgg, lowStockCount, lockedCount, stores] =
      await Promise.all([
        prisma.sale.count({
          where: {
            createdAt: range,
            status: { not: "cancelled" },
          },
        }),
        prisma.sale.aggregate({
          where: {
            createdAt: range,
            status: { not: "cancelled" },
            payment: { is: { status: "confirmed" } },
          },
          _sum: { finalAmount: true },
        }),
        prisma.product.count({
          where: { isActive: true, quantity: { lte: LOW_STOCK_THRESHOLD } },
        }),
        prisma.user.count({ where: { loginLockedAt: { not: null } } }),
        prisma.supermarket.findMany({
          where: { subscriptionEndAt: { not: null } },
          select: { subscriptionEndAt: true, subscriptionBonusDays: true },
        }),
      ]);

    const endedCount = stores.filter((store) => {
      const effectiveEnd = effectiveSubscriptionEnd(
        store.subscriptionEndAt,
        store.subscriptionBonusDays,
      );
      return effectiveEnd !== null && now.getTime() >= effectiveEnd.getTime();
    }).length;

    const revenue = revenueAgg._sum.finalAmount
      ? Number(revenueAgg._sum.finalAmount)
      : 0;

    await createNotification({
      recipientId: user.id,
      supermarketId: null,
      type: "ADMIN_WEEKLY_DIGEST",
      severity: endedCount > 0 || lockedCount > 0 ? "warning" : "info",
      title: "Weekly marketplace summary",
      body: `${formatBusinessDate(prevWeekStart)} – ${formatBusinessDate(addZonedDays(thisWeekStart, -1))}: ${salesCount} sale(s), TZS ${revenue.toLocaleString()} confirmed revenue. ${endedCount} store(s) with an ended subscription, ${lockedCount} locked account(s), ${lowStockCount} product(s) at low-stock level.`,
      linkPath: "/admin",
      entityType: null,
      entityId: null,
      dedupeKey: `ADMIN_WEEKLY_DIGEST:${prevWeekStart.getTime()}:${user.id.toString()}`,
      dedupeOnce: true,
    });
  } catch (error) {
    if (!isMissingNotificationTable(error)) {
      console.error("Weekly admin digest sweep failed:", error);
    }
  }
}
