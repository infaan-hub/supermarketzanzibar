// GET /api/supermarkets/[id]/og-image - The designed gateway artwork for
// one supermarket (circular photo, name, "SCAN HERE", QR to its
// `/login/<id>` page, tagline) rendered as PNG. Used as that login URL's
// Open Graph image so WhatsApp and other link previews show the gateway.

import { NextResponse } from "next/server";
import sharp from "sharp";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { qrCodeSvg } from "@/lib/media";
import { DEFAULT_STORE_SETTINGS } from "@/lib/store-settings";
import { buildSupermarketGatewaySvg } from "@/lib/supermarket-gateway-image";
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
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) {
    return new NextResponse("Not found", { status: 404 });
  }

  try {
    const supermarket = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
      select: {
        id: true,
        name: true,
        location: true,
        phone: true,
        imageData: true,
        imageContentType: true,
      },
    });
    if (!supermarket) {
      return new NextResponse("Not found", { status: 404 });
    }

    const loginUrl = supermarketLoginUrl(
      env.publicUrl,
      supermarket.id.toString(),
    );
    const qrPng = await sharp(Buffer.from(qrCodeSvg(loginUrl, 8)))
      .png()
      .toBuffer();
    const photoDataUrl = supermarket.imageData
      ? `data:${supermarket.imageContentType || "image/jpeg"};base64,${Buffer.from(new Uint8Array(supermarket.imageData)).toString("base64")}`
      : null;

    const svg = buildSupermarketGatewaySvg({
      name: supermarket.name,
      tagline: DEFAULT_STORE_SETTINGS.storeTagline,
      detailLine: [supermarket.location, supermarket.phone]
        .filter(Boolean)
        .join(" · "),
      photoDataUrl,
      qrDataUrl: `data:image/png;base64,${qrPng.toString("base64")}`,
    });
    const png = await sharp(Buffer.from(svg)).png().toBuffer();

    return new NextResponse(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control":
          "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  } catch (error) {
    console.error("Supermarket gateway image generation failed:", error);
    return new NextResponse("Unavailable", { status: 500 });
  }
}
