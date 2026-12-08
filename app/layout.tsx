import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AuthProvider } from "@/components/auth/auth-provider";
import { NotificationsProvider } from "@/components/notifications/notifications-provider";
import { ToastProvider } from "@/components/ui/toast";
import { Shell } from "@/components/layout/shell";
import { env } from "@/lib/env";

const APP_TITLE = "Marketplace Zanzibar — POS, Inventory & Store Management";
const APP_DESCRIPTION =
  "Marketplace Zanzibar point of sale, barcode inventory, and sales analytics for every store.";
const APP_ICON_URL = `${env.publicUrl}/icon-512.png`;

export const metadata: Metadata = {
  metadataBase: new URL(env.publicUrl),
  title: APP_TITLE,
  description: APP_DESCRIPTION,
  applicationName: "Marketplace",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: ["/favicon.ico"],
  },
  appleWebApp: {
    capable: true,
    title: "Marketplace",
    statusBarStyle: "default",
  },
  other: {
    // Older iOS only honours the apple-prefixed capable meta for
    // chromeless home-screen apps; modern browsers use the manifest
    // (`mobile-web-app-capable` is emitted from appleWebApp above).
    "apple-mobile-web-app-capable": "yes",
  },
  openGraph: {
    title: APP_TITLE,
    description: APP_DESCRIPTION,
    siteName: "Marketplace",
    type: "website",
    locale: "en_TZ",
    url: "/",
    images: [
      {
        url: APP_ICON_URL,
        width: 512,
        height: 512,
        alt: "Marketplace app icon",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: APP_TITLE,
    description: APP_DESCRIPTION,
    images: [{ url: APP_ICON_URL, alt: "Marketplace app icon" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#4CAF50",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="bg-canvas text-foreground">
        <AuthProvider>
          <ToastProvider>
            <NotificationsProvider>
              <Shell title="Marketplace Zanzibar">{children}</Shell>
            </NotificationsProvider>
          </ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
