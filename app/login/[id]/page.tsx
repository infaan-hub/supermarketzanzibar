// Per-supermarket sign-in page (`/login/<id>`).
//
// Server half: generates this supermarket's own Open Graph / Twitter tags
// (name, location, and its photo) so links shared to WhatsApp and other
// apps preview as that supermarket, then renders the client login form.

import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { supermarketLoginUrl } from "@/lib/supermarket-links";
import StoreLoginPage from "./store-login";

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

async function loadSupermarketForMetadata(rawId: string) {
  const supermarketId = parseSupermarketId(rawId);
  if (!supermarketId) return null;
  try {
    return await prisma.supermarket.findUnique({
      where: { id: supermarketId },
      select: {
        name: true,
        location: true,
        phone: true,
        imageName: true,
        imageContentType: true,
        updatedAt: true,
      },
    });
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const origin = env.publicUrl;
  const loginUrl = supermarketLoginUrl(origin, id);
  const supermarket = await loadSupermarketForMetadata(id);

  if (!supermarket) {
    const title = "Supermarket sign in";
    const description =
      "Staff sign-in for your supermarket on Marketplace Zanzibar.";
    return {
      title: "Marketplace",
      description,
      alternates: { canonical: loginUrl },
      openGraph: {
        type: "website",
        siteName: "Marketplace Zanzibar",
        url: loginUrl,
        title,
        description,
        images: [{ url: `${origin}/icon-512.png`, alt: "Marketplace Zanzibar" }],
      },
      twitter: {
        card: "summary",
        title,
        description,
        images: [`${origin}/icon-512.png`],
      },
    };
  }

  const title = `${supermarket.name} | Staff Sign In`;
  const placeParts = [supermarket.location, supermarket.phone].filter(Boolean);
  const description =
    `Sign in to ${supermarket.name}` +
    (placeParts.length > 0 ? ` · ${placeParts.join(" · ")}` : "") +
    ". Managers and marketmasters assigned to this supermarket only.";
  // The gateway artwork (photo circle, name, Scan Here QR, tagline) is
  // this URL's Open Graph image, so WhatsApp/link previews show it.
  const image = `${origin}/api/supermarkets/${id}/og-image?v=${supermarket.updatedAt.getTime()}`;

  return {
    // Document title stays the system name so iOS pre-fills the
    // home-screen app name as "Marketplace"; the supermarket name
    // lives only in the Open Graph/Twitter titles below.
    title: "Marketplace",
    description,
    // Installing from this gateway link launches straight back here
    // (per-supermarket manifest start_url), always under the system
    // Marketplace name and logo.
    manifest: `${origin}/login/${id}/manifest.webmanifest?v=2`,
    appleWebApp: {
      capable: true,
      title: "Marketplace",
      statusBarStyle: "default",
    },
    alternates: { canonical: loginUrl },
    openGraph: {
      type: "website",
      siteName: "Marketplace Zanzibar",
      url: loginUrl,
      title,
      description,
      images: [{ url: image, width: 1200, height: 630, alt: supermarket.name }],
    },
    twitter: {
      card: "summary",
      title,
      description,
      images: [image],
    },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <StoreLoginPage id={id} />;
}
