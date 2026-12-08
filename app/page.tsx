// Root entry (`/`): Marketplace store chooser for guests. Signed-in staff
// are sent to their portal home by the picker; each store links to its own
// `/login/<id>` sign-in page. This server page carries the Marketplace
// Open Graph/twitter tags with the app icon so shared links preview well.

import type { Metadata } from "next";
import { StorePicker } from "@/components/home/store-picker";
import { env } from "@/lib/env";

const TITLE = "Marketplace — Choose your store";
const DESCRIPTION =
  "Choose your store to sign in to Marketplace Zanzibar — point of sale, barcode inventory, and sales analytics.";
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

export default function HomePage() {
  return <StorePicker />;
}
