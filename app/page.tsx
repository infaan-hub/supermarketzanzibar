// Root landing (`/`): Marketplace platform intro. The store chooser lives at
// `/stores`; staff sign in from there on each store's own `/login/<id>` page.

import type { Metadata } from "next";
import Link from "next/link";
import { MarketplaceMark } from "@/components/ui/icons";
import { env } from "@/lib/env";

const TITLE = "Marketplace";
const DESCRIPTION =
  "Supermarket and pharmacy management for Zanzibar: point of sale, barcode inventory, stock control and sales analytics.";
const ICON_URL = `${env.publicUrl}/icon-512.png`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    siteName: "Marketplace",
    type: "website",
    locale: "en_TZ",
    url: "/",
    images: [
      {
        url: ICON_URL,
        width: 512,
        height: 512,
        alt: "Marketplace app icon",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: ICON_URL, alt: "Marketplace app icon" }],
  },
};

/** WhatsApp contact for stores that want to join the platform. */
const JOIN_WHATSAPP_URL = "https://wa.me/255711252758";

export default function HomePage() {
  return (
    <main className="flex min-h-[84vh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-xl space-y-8 text-center">
        <div className="flex flex-col items-center gap-3">
          {/* Same small logo as the store chooser. */}
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FCFAEE]">
            <MarketplaceMark className="h-6 w-auto max-w-[80%]" />
          </span>
          <div>
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Marketplace
            </h1>
            <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-primary">
              Zanzibar
            </p>
          </div>
        </div>

        <p className="mx-auto max-w-md text-sm leading-relaxed text-muted sm:text-base">
          One platform to run your supermarket or pharmacy: point of sale with
          barcode scanning, stock and expiry control, receipts, sales analytics
          and store management.
        </p>

        <div className="flex flex-col items-center gap-3">
          <a
            href={JOIN_WHATSAPP_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-11 items-center justify-center rounded-full bg-primary px-8 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover"
          >
            Join in Marketplace
          </a>
          <Link
            href="/stores"
            className="text-xs font-medium text-muted transition-colors hover:text-foreground hover:underline"
          >
            Store staff sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
