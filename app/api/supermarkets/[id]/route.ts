// GET /api/supermarkets/[id] - Public supermarket detail for its
// `/login/<id>` sign-in page. Exposes only display fields (name, location,
// phone, photo).

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { json, notFound, serverError } from "@/lib/http";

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
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supermarketId = parseSupermarketId(id);
  if (!supermarketId) return notFound("Supermarket not found.");

  try {
    const supermarket = await prisma.supermarket.findUnique({
      where: { id: supermarketId },
      select: {
        id: true,
        name: true,
        location: true,
        phone: true,
        imageName: true,
        imageContentType: true,
        updatedAt: true,
      },
    });
    if (!supermarket) return notFound("Supermarket not found.");

    const hasImage = Boolean(
      supermarket.imageName || supermarket.imageContentType,
    );
    const idString = supermarket.id.toString();

    return json(
      {
        supermarket: {
          id: idString,
          name: supermarket.name,
          location: supermarket.location,
          phone: supermarket.phone,
          image_available: hasImage,
          image_url: hasImage
            ? `/api/admin/supermarkets/${idString}/image?v=${supermarket.updatedAt.getTime()}`
            : null,
        },
      },
      { headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } },
    );
  } catch (error) {
    console.error("Load supermarket failed:", error);
    return serverError("Unable to load supermarket.");
  }
}
