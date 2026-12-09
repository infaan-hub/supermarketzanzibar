// GET /api/supermarkets/[id]/login-qr - QR code (SVG) encoding one
// supermarket's public sign-in URL (`/login/<id>`), for the admin
// management gateway card and the manager settings gateway. Admins may
// load any store's QR; a manager only their own store's. The URL itself
// is public.

import { withRls } from "@/lib/rls";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { forbidden, json, notFound, serverError } from "@/lib/http";
import { requireAuth } from "@/lib/auth/request";
import { normalizeRole } from "@/lib/auth/roles";
import { qrCodeSvg } from "@/lib/media";
import { supermarketLoginUrl } from "@/lib/supermarket-links";

export const dynamic = "force-dynamic";

function parseSupermarketId(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  try {
    const parsed = BigInt(raw);
    return parsed > 0n ? parsed : null;
  } catch {
    return null;
  }
}

async function handleGET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) return notFound("Supermarket not found.");

  const guard = await requireAuth(request);
  if (!guard.ok) return guard.response;
  const role = normalizeRole(guard.user.role);
  const isOwningManager =
    role === "manager" &&
    guard.user.supermarketId?.toString() === supermarketId.toString();
  if (role !== "admin" && !isOwningManager) {
    return forbidden("This store's sign-in QR belongs to another supermarket.");
  }

  try {
    const supermarket = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
      select: { id: true },
    });
    if (!supermarket) return notFound("Supermarket not found.");

    const url = supermarketLoginUrl(env.publicUrl, supermarket.id.toString());
    const svg = qrCodeSvg(url, 6);

    return json(
      { url, svg },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Load supermarket login QR failed:", error);
    return serverError("Unable to generate the sign-in QR code.");
  }
}

// Apply request-scoped Row-Level Security context to every handler.
export const GET = withRls(handleGET);
