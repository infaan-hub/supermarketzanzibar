// GET /login/<id>/manifest.webmanifest - Install manifest scoped to one
// supermarket. Installing the app from that supermarket's gateway link
// (`/login/<id>`) launches straight back to its onboarding/login instead
// of the root picker, under that supermarket's own name.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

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

const ICONS = [
  { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  {
    src: "/icon-maskable-512.png",
    sizes: "512x512",
    type: "image/png",
    purpose: "maskable",
  },
];

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supermarketId = parseSupermarketId(id);

  let name = "Marketplace Zanzibar";
  let found = false;
  if (supermarketId) {
    try {
      const supermarket = await prisma.supermarket.findUnique({
        where: { id: supermarketId },
        select: { name: true },
      });
      if (supermarket?.name.trim()) {
        name = supermarket.name.trim();
        found = true;
      }
    } catch {
      // fall through to the generic manifest below
    }
  }

  const scoped = found;
  const body = {
    name,
    short_name: name.length > 18 ? `${name.slice(0, 17).trimEnd()}…` : name,
    description: `Staff POS and inventory for ${name} on Marketplace Zanzibar`,
    id: scoped ? `/login/${id}` : "/",
    start_url: scoped ? `/login/${id}` : "/",
    scope: "/",
    display: "standalone",
    background_color: "#FCFAEE",
    theme_color: "#4CAF50",
    icons: ICONS,
  };

  return new NextResponse(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
