// GET /api/supermarkets/[id]/login-qr - QR code (SVG) encoding one
// supermarket's public sign-in URL (`/login/<id>`), for the admin
// management gateway card. Admin only; the URL itself is public.

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { json, notFound, serverError } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/request";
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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdmin(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) return notFound("Supermarket not found.");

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
