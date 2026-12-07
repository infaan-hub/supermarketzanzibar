"use client";

// Admin supermarket gateway: the designed sign-in pass for one supermarket
// shown on `/admin/management/<id>` — circular photo, supermarket name,
// "Scan Here", a QR code to its `/login/<id>` page, and its tagline — plus
// the copyable login link and a WhatsApp share button.

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CheckIcon,
  CopyIcon,
  LinkIcon,
  QrCodeIcon,
  ShareIcon,
  SupermarketLogoIcon,
} from "@/components/ui/icons";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import { fetchSupermarketLoginQr } from "@/lib/api";
import {
  supermarketLoginUrl,
  whatsappShareUrl,
} from "@/lib/supermarket-links";
import type { Supermarket } from "@/types/api";

export function SupermarketGateway({
  supermarket,
}: {
  supermarket: Supermarket;
}) {
  const { settings } = useStoreSettings(supermarket.id);
  const [qr, setQr] = React.useState<{ url: string; svg: string } | null>(null);
  const [qrFailed, setQrFailed] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const copyTimer = React.useRef<number | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    fetchSupermarketLoginQr(supermarket.id)
      .then((res) => {
        if (!cancelled) setQr(res);
      })
      .catch(() => {
        if (!cancelled) setQrFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [supermarket.id]);

  React.useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const fallbackUrl = supermarketLoginUrl(
    typeof window !== "undefined"
      ? window.location.origin
      : "https://infaanmarketplace.vercel.app",
    supermarket.id,
  );
  const loginUrl = qr?.url ?? fallbackUrl;
  const tagline =
    settings.storeTagline.trim() ||
    [supermarket.location, supermarket.phone].filter(Boolean).join(" · ") ||
    "Marketplace Zanzibar";
  const qrSrc = qr
    ? `data:image/svg+xml;utf8,${encodeURIComponent(qr.svg)}`
    : null;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(loginUrl);
    } catch {
      return;
    }
    setCopied(true);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Card>
      <CardHeader className="p-3 pb-1.5 sm:p-5">
        <CardTitle className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-subtle text-muted">
            <QrCodeIcon className="h-4 w-4" />
          </span>
          Supermarket gateway
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-3 pt-3 sm:p-5 sm:pt-5">
        <div className="mx-auto w-full max-w-[300px] rounded-3xl border border-border bg-gradient-to-b from-surface-subtle to-background px-4 py-5 text-center shadow-sm">
          {supermarket.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={supermarket.image_url}
              alt=""
              className="mx-auto h-20 w-20 rounded-full object-cover ring-2 ring-primary/50"
            />
          ) : (
            <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-primary/15 text-primary ring-2 ring-primary/50">
              <SupermarketLogoIcon className="h-9 w-9" />
            </span>
          )}
          <p className="mt-3 font-display text-lg font-bold leading-tight text-foreground">
            {supermarket.name}
          </p>
          <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.24em] text-muted">
            Scan Here
          </p>
          <div className="mt-3">
            {qrSrc ? (
              <div className="barcode-paper mx-auto w-fit rounded-2xl bg-white p-3 shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrSrc}
                  alt={`QR code to the ${supermarket.name} sign-in page`}
                  className="h-44 w-44"
                />
              </div>
            ) : qrFailed ? (
              <div className="barcode-paper mx-auto flex h-44 w-44 items-center justify-center rounded-2xl bg-white p-3 text-center text-xs text-black">
                QR unavailable — use the link below
              </div>
            ) : (
              <div
                className="mx-auto h-44 w-44 animate-pulse rounded-2xl bg-surface-subtle"
                aria-hidden="true"
              />
            )}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted">{tagline}</p>
        </div>

        <div className="mx-auto w-full max-w-[420px] space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-subtle px-3 py-2">
            <LinkIcon className="h-4 w-4 shrink-0 text-muted" />
            <a
              href={loginUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={loginUrl}
              className="min-w-0 flex-1 truncate font-mono text-xs text-primary hover:underline"
            >
              {loginUrl}
            </a>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted transition-colors hover:bg-white/[0.06] hover:text-foreground"
            >
              {copied ? (
                <CheckIcon className="h-3.5 w-3.5 text-primary" />
              ) : (
                <CopyIcon className="h-3.5 w-3.5" />
              )}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <a
              href={whatsappShareUrl(loginUrl, supermarket.name)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover"
            >
              <ShareIcon className="h-4 w-4" />
              Share on WhatsApp
            </a>
            <a
              href={loginUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-white/10 bg-[#38383f] px-4 text-sm font-semibold text-foreground shadow-sm transition-colors hover:border-white/20 hover:bg-[#46464f]"
            >
              Open sign-in page
            </a>
          </div>

          <p className="text-center text-[11px] leading-relaxed text-muted">
            Staff scan the code or open the link to reach {supermarket.name}
            &rsquo;s own sign-in page.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
