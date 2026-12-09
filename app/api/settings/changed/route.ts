// POST /api/settings/changed - Report a store/POS settings change to other
// administrators. Settings themselves are stored client-side (localStorage);
// this endpoint only fans out the admin notification.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { badRequest, json } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/request";
import { notifyAdmins, notifySupermarketUsers } from "@/lib/notifications";
import { parseSupermarketId } from "@/services/supermarket.service";

async function handlePOST(request: NextRequest) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  const body = (await request.json().catch(() => null)) as {
    summary?: unknown;
    supermarketId?: unknown;
  } | null;

  const summary =
    typeof body?.summary === "string" ? body.summary.trim().slice(0, 400) : "";
  if (!summary) return badRequest("A change summary is required.");

  const supermarketId = parseSupermarketId(body?.supermarketId);
  if (supermarketId === undefined) {
    return badRequest("Invalid supermarket ID.");
  }

  await notifyAdmins({
    type: "SETTINGS_CHANGED",
    severity: "info",
    title: "Store settings changed",
    body: summary,
    linkPath: "/settings",
    supermarketId,
    excludeUserId: guard.user.id,
  });

  // A change scoped to one store also goes to that store's own
  // managers/marketmasters, so they are not surprised by receipt/POS
  // behavior changes at their till.
  if (supermarketId) {
    await notifySupermarketUsers(
      supermarketId,
      ["manager", "marketmaster"],
      {
        type: "SETTINGS_CHANGED",
        severity: "info",
        title: "Store settings changed",
        body: summary,
        linkPath: "/settings",
        supermarketId,
        excludeUserId: guard.user.id,
      },
    ).catch(() => undefined);
  }

  return json({ ok: true });
}

// Apply request-scoped Row-Level Security context to every handler.
export const POST = withRls(handlePOST);
