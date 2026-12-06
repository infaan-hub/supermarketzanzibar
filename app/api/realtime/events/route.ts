// GET /api/realtime/events — Server-Sent Events stream for live 3D Digital Twin
// synchronization (Phase 12).
//
// EventSource cannot send custom headers in browsers, so we accept either a
// standard `Authorization: Bearer <token>` header or `?token=<accessToken>`.

import type { NextRequest } from "next/server";
import {
  authenticateTokenString,
  extractBearerToken,
} from "@/lib/auth/request";
import { isExplorerRole, normalizeRole } from "@/lib/auth/roles";
import {
  isPlatformRole,
  isStoreStaffRole,
  ownSupermarketId,
} from "@/lib/supermarket-access";
import { prisma } from "@/lib/db";
import { forbidden, unauthorized } from "@/lib/http";
import { subscribeInventoryEvents } from "@/lib/realtime/event-bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token =
    extractBearerToken(request) ?? searchParams.get("token")?.trim() ?? null;

  const auth = await authenticateTokenString(token);
  if (!auth.ok) {
    return unauthorized(auth.error);
  }
  if (!isExplorerRole(auth.user.role)) {
    return forbidden("Authorized store viewer or staff access is required.");
  }

  // Isolation: platform roles receive every event; store staff only events
  // for their own supermarket's products, suppliers only their products.
  const unrestricted = isPlatformRole(auth.user.role);
  const ownStoreId = isStoreStaffRole(auth.user.role)
    ? ownSupermarketId(auth.user)
    : null;
  let supplierId: bigint | null = null;
  if (normalizeRole(auth.user.role) === "supplier") {
    const supplier = await prisma.supplier.findFirst({
      where: { userId: auth.user.id },
      select: { id: true },
    });
    supplierId = supplier?.id ?? -1n;
  }
  const visibilityCache = new Map<string, boolean>();
  const eventVisible = async (productId?: string): Promise<boolean> => {
    if (unrestricted) return true;
    if (!productId || !/^\d+$/.test(productId)) return false;
    const cached = visibilityCache.get(productId);
    if (cached !== undefined) return cached;
    let visible = false;
    try {
      const product = await prisma.product.findUnique({
        where: { id: BigInt(productId) },
        select: { supermarketId: true, supplierId: true },
      });
      if (product) {
        visible =
          supplierId !== null
            ? product.supplierId === supplierId
            : ownStoreId !== null && product.supermarketId === ownStoreId;
      }
    } catch {
      visible = false;
    }
    visibilityCache.set(productId, visible);
    return visible;
  };

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // Stream already closed by client.
        }
      };

      send(
        `event: connected\ndata: ${JSON.stringify({
          type: "connected",
          timestamp: new Date().toISOString(),
          user: auth.user.username,
        })}\n\n`,
      );

      unsubscribe = subscribeInventoryEvents((event) => {
        if (unrestricted) {
          send(`event: inventory\ndata: ${JSON.stringify(event)}\n\n`);
          return;
        }
        void eventVisible(event.productId).then((visible) => {
          if (visible) {
            send(`event: inventory\ndata: ${JSON.stringify(event)}\n\n`);
          }
        });
      });

      heartbeat = setInterval(() => {
        send(`: heartbeat ${Date.now()}\n\n`);
      }, 20_000);

      request.signal.addEventListener("abort", () => {
        if (heartbeat) clearInterval(heartbeat);
        if (unsubscribe) unsubscribe();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      });
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      if (unsubscribe) unsubscribe();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
