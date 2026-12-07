"use client";

// Admin supermarket gateway: the designed sign-in pass for one supermarket
// shown on `/admin/management/<id>` — circular photo, supermarket name,
// "Scan Here", a QR code to its `/login/<id>` page, and its tagline — plus
// the copyable login link and a WhatsApp share that sends the gateway
// image together with the link.

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  LinkIcon,
  QrCodeIcon,
  ShareIcon,
  SupermarketLogoIcon,
} from "@/components/ui/icons";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import { useToast } from "@/components/ui/toast";
import { fetchSupermarketLoginQr } from "@/lib/api";
import {
  supermarketLoginUrl,
  whatsappShareUrl,
} from "@/lib/supermarket-links";
import type { Supermarket } from "@/types/api";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image failed to load"));
    img.src = src;
  });
}

export function SupermarketGateway({
  supermarket,
}: {
  supermarket: Supermarket;
}) {
  const { settings } = useStoreSettings(supermarket.id);
  const toast = useToast();
  const [qr, setQr] = React.useState<{ url: string; svg: string } | null>(null);
  const [qrFailed, setQrFailed] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [sharing, setSharing] = React.useState(false);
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

  /** Renders the gateway card (photo circle, name, Scan Here, QR, tagline)
   *  to a PNG file for sharing/downloading. Null when QR is unavailable. */
  async function buildGatewayPngFile(): Promise<File | null> {
    try {
      const size = 1080;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.textAlign = "center";

      // Circular supermarket photo (initials fallback when none usable).
      const cx = size / 2;
      const cy = 205;
      const r = 125;
      const drawInitials = () => {
        ctx.fillStyle = "#e8f5e9";
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        const initials = supermarket.name
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((word) => word.charAt(0).toUpperCase())
          .join("");
        ctx.fillStyle = "#2e7d32";
        ctx.font = "700 92px system-ui, sans-serif";
        ctx.fillText(initials || "?", cx, cy + 34);
      };
      let drewPhoto = false;
      if (supermarket.image_url) {
        const photo = await loadImage(supermarket.image_url).catch(
          () => null,
        );
        if (photo) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.clip();
          const scale = Math.max((r * 2) / photo.width, (r * 2) / photo.height);
          const w = photo.width * scale;
          const h = photo.height * scale;
          ctx.drawImage(photo, cx - w / 2, cy - h / 2, w, h);
          ctx.restore();
          drewPhoto = true;
        }
      }
      if (!drewPhoto) drawInitials();
      ctx.lineWidth = 8;
      ctx.strokeStyle = "#4CAF50";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      // Supermarket name (shrinks to fit long names).
      let fontSize = 66;
      ctx.fillStyle = "#111827";
      ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
      while (
        ctx.measureText(supermarket.name).width > size - 160 &&
        fontSize > 34
      ) {
        fontSize -= 4;
        ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
      }
      ctx.fillText(supermarket.name, cx, 432);

      // "SCAN HERE" label.
      ctx.fillStyle = "#6b7280";
      ctx.font = "600 30px system-ui, sans-serif";
      (ctx as { letterSpacing?: string }).letterSpacing = "10px";
      ctx.fillText("SCAN HERE", cx, 486);
      (ctx as { letterSpacing?: string }).letterSpacing = "0px";

      // QR code (fetch it now if the card's QR hasn't loaded yet).
      let qrImageSrc = qrSrc;
      if (!qrImageSrc) {
        const fetched = await fetchSupermarketLoginQr(supermarket.id).catch(
          () => null,
        );
        if (fetched) {
          setQr(fetched);
          qrImageSrc = `data:image/svg+xml;utf8,${encodeURIComponent(fetched.svg)}`;
        }
      }
      if (!qrImageSrc) return null;
      const qrImg = await loadImage(qrImageSrc);
      ctx.drawImage(qrImg, cx - 190, 522, 380, 380);

      // Tagline + location/phone + the sign-in URL printed on the image
      // itself, so the link travels with the picture in every chat app.
      ctx.fillStyle = "#374151";
      ctx.font = "400 34px system-ui, sans-serif";
      ctx.fillText(tagline, cx, 952);
      const detail = [supermarket.location, supermarket.phone]
        .filter(Boolean)
        .join(" · ");
      if (detail) {
        ctx.fillStyle = "#6b7280";
        ctx.font = "400 28px system-ui, sans-serif";
        ctx.fillText(detail, cx, 994);
      }
      ctx.fillStyle = "#2e7d32";
      ctx.font = "600 25px ui-monospace, monospace";
      ctx.fillText(loginUrl, cx, 1034);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) return null;
      const safeName =
        supermarket.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "supermarket";
      return new File([blob], `${safeName}-gateway.png`, {
        type: "image/png",
      });
    } catch {
      return null;
    }
  }

  /** Shares the gateway image + sign-in link via the native share sheet
   *  (pick WhatsApp there); where file-sharing is unavailable (desktop),
   *  downloads the image and opens wa.me with the link ready to send. */
  async function handleWhatsAppShare() {
    if (sharing) return;
    setSharing(true);
    try {
      const text = `Sign in to ${supermarket.name} here: ${loginUrl}`;
      const file = await buildGatewayPngFile();
      if (
        file &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({
            files: [file],
            title: supermarket.name,
            text,
          });
          return;
        } catch (err) {
          if (err instanceof Error && err.name === "AbortError") return;
          // fall through to the WhatsApp link
        }
      }
      // Desktop fallback: wa.me links cannot carry attachments, so save
      // the gateway image first and open WhatsApp with the link ready —
      // attach the downloaded image (paperclip) to send both together.
      // (The sent link's preview also shows this same gateway image via
      // the login URL's Open Graph tags.)
      if (file) {
        downloadGatewayFile(file);
        toast.success(
          "Gateway image downloaded — attach it in WhatsApp to send it with the link.",
        );
      }
      window.open(
        whatsappShareUrl(loginUrl, supermarket.name),
        "_blank",
        "noopener,noreferrer",
      );
    } finally {
      setSharing(false);
    }
  }

  function downloadGatewayFile(file: File) {
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = file.name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleDownloadImage() {
    if (sharing) return;
    setSharing(true);
    try {
      const file = await buildGatewayPngFile();
      if (file) downloadGatewayFile(file);
    } finally {
      setSharing(false);
    }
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
            <button
              type="button"
              onClick={() => void handleWhatsAppShare()}
              disabled={sharing}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover disabled:opacity-60"
            >
              <ShareIcon className="h-4 w-4" />
              {sharing ? "Preparing…" : "Share on WhatsApp"}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadImage()}
              disabled={sharing}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-white/10 bg-[#38383f] px-4 text-sm font-semibold text-foreground shadow-sm transition-colors hover:border-white/20 hover:bg-[#46464f] disabled:opacity-60"
            >
              <DownloadIcon className="h-4 w-4" />
              Gateway image
            </button>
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
            On phones the gateway image and sign-in link are shared
            together in one go. On desktop the image downloads first —
            attach it in WhatsApp (paperclip) so it goes with the link.
            Staff scan the code or tap the link to reach {supermarket.name}
            &rsquo;s own sign-in page.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
