// Persisted per-user notifications for the header bell.
//
// Business events create rows here (stock levels, pending payments, account
// and supermarket administration, security); the /api/notifications routes
// serve them to the signed-in recipient. Creation is best-effort: failures
// (including a database where the notification table is not migrated yet)
// are logged and swallowed so a notification can never break the underlying
// business transaction, mirroring recordAuditLog.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { sendPushToUser } from "@/lib/push";
import { LOW_STOCK_THRESHOLD } from "@/lib/inventory";
import { formatBusinessDate, formatBusinessDateTime } from "@/lib/format";
import {
  subscriptionNotice,
  subscriptionNoticeDedupeKey,
} from "@/lib/subscription";
import { normalizeRole } from "@/lib/auth/roles";
import { startOfZonedDay } from "@/lib/timezone";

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
    const admins = await prisma.user.findMany({
      where: {
        role: "admin",
        isActive: true,
        ...(payload.excludeUserId ? { id: { not: payload.excludeUserId } } : {}),
      },
      select: { id: true },
    });
    await notifyUsers(
      admins.map((admin) => admin.id),
      payload,
    );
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
