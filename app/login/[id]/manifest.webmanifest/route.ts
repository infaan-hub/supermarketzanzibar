// GET /login/<id>/manifest.webmanifest - Install manifest for installs
// made from one supermarket's gateway link (`/login/<id>`). The app
// identity is always the system Marketplace branding (name + logo
// icons); only the launch target is per-supermarket, so the installed
// app opens straight on that supermarket's onboarding/login instead of
// the root picker.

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

  let found = false;
  if (supermarketId) {
    try {
      const supermarket = await prisma.supermarket.findUnique({
        where: { id: supermarketId },
        select: { id: true },
      });
      found = Boolean(supermarket);
    } catch {
      // fall through to the generic manifest below
    }
  }

  const scoped = found;
  const body = {
    name: "Marketplace Zanzibar",
    short_name: "Marketplace",
    description:
      "Marketplace Zanzibar point of sale, barcode inventory, and order analytics platform",
    id: scoped ? `/login/${id}` : "/",
    start_url: scoped ? `/login/${id}` : "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui", "browser"],
    background_color: "#FCFAEE",
    theme_color: "#4CAF50",
    icons: ICONS,
  };

  return new NextResponse(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
