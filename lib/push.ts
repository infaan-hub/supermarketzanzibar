// Why: server-side Web Push (VAPID) delivery for browser devices.
//
// Sends `web-push` encrypted payloads to a user's subscribed device
// endpoints. Delivery is best-effort: expired endpoints (404/410) are
// deleted, other failures are logged — a push problem must never break the
// originating business transaction. Disabled entirely until both VAPID
// keys are configured (see .env.example / scripts/generate-vapid-keys.mjs).

import { sendNotification, setVapidDetails } from "web-push";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";

let vapidConfigured = false;

function ensureVapidConfigured(): boolean {
  if (!env.webPushEnabled) return false;
  if (!vapidConfigured) {
    setVapidDetails(env.vapidSubject, env.vapidPublicKey, env.vapidPrivateKey);
    vapidConfigured = true;
  }
  return true;
}

export interface PushPayload {
  title: string;
  body: string;
  /** Operational path opened when the notification is clicked. */
  url: string;
}

/**
 * Send a push to every subscribed device of one user.
 * Returns the number of devices successfully notified.
 */
export async function sendPushToUser(
  userId: bigint,
  payload: PushPayload,
): Promise<number> {
  if (!ensureVapidConfigured()) return 0;

  let subscriptions: Array<{
    id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }>;
  try {
    subscriptions = await prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
  } catch (error) {
    console.error("Push subscription lookup failed:", error);
    return 0;
  }
  if (subscriptions.length === 0) return 0;

  const body = JSON.stringify(payload);
  let delivered = 0;

  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          body,
          { timeout: 3000, TTL: 24 * 60 * 60 },
        );
        delivered += 1;
      } catch (error) {
        const statusCode =
          error instanceof Error &&
          "statusCode" in error &&
          typeof (error as { statusCode?: unknown }).statusCode === "number"
            ? (error as { statusCode: number }).statusCode
            : null;
        if (statusCode === 404 || statusCode === 410) {
          // Endpoint is gone for good — drop the stale subscription.
          await prisma.pushSubscription
            .delete({ where: { id: subscription.id } })
            .catch(() => undefined);
        } else {
          console.error("Web Push delivery failed:", error);
        }
      }
    }),
  );

  return delivered;
}
