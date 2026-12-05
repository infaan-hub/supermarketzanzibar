// Market POS landing page.
//
// Deliberately minimal: the marketmaster picks one of the two checkout flows.
// Categories and popular products belong to the storefront/manager POS, not
// this barcode-first terminal.

"use client";

import Link from "next/link";

function CameraIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-6 w-6"
    >
      <path d="M4 7h2.5l1.4-2h8.2l1.4 2H20a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13" r="3.4" />
    </svg>
  );
}

function ClipboardIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-6 w-6"
    >
      <path d="M9 4h6a1 1 0 0 1 1 1v2H8V5a1 1 0 0 1 1-1Z" />
      <path d="M8 6H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-2" />
      <path d="m9 13 2 2 4-4" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
    >
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

const INSTORE_POINTS = [
  "Camera scan every stock label",
  "Accept beep · duplicate reject beep",
  "Barcode-level cart and receipt",
];

const PREORDER_POINTS = [
  "Customer orders waiting at the counter",
  "Premium Cart / Order ID ticket",
  "Confirm, collect payment, print receipt",
];

export default function MarketPosPage() {
  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6">
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-primary">
          Market POS
        </p>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Choose a checkout flow
        </h1>
        <p className="max-w-2xl text-xs text-muted sm:text-sm">
          Scan physical barcodes for a walk-in sale, or open a customer preorder
          and take payment at the counter.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Link
          href="/manager/pos/camera"
          className="group relative overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#2a2a2e] p-6 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-[#4CAF50]/40 hover:shadow-[0_18px_48px_rgba(0,0,0,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[#4CAF50]/15 blur-2xl transition-opacity duration-200 group-hover:opacity-100" />
          <div className="relative space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#4CAF50] text-white shadow-[0_10px_28px_rgba(76,175,80,0.35)]">
                <CameraIcon />
              </div>
              <span className="rounded-full border border-[#4CAF50]/30 bg-[#4CAF50]/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#7ed784]">
                In-store
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-bold text-white">
                InStore
              </h2>
              <p className="text-sm text-muted">
                Open the camera and scan each physical unit. New labels beep in,
                duplicates buzz out, then the cart takes payment.
              </p>
            </div>

            <ul className="space-y-2 text-xs text-muted">
              {INSTORE_POINTS.map((point) => (
                <li key={point} className="flex items-center gap-2">
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#4CAF50]/15 text-[#7ed784]">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="h-2.5 w-2.5"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  </span>
                  {point}
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between border-t border-white/[0.07] pt-4">
              <span className="text-sm font-semibold text-white">
                Open camera scanner
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#4CAF50]/15 text-[#7ed784]">
                <ArrowIcon />
              </span>
            </div>
          </div>
        </Link>

        <Link
          href="/manager/pos/preorder"
          className="group relative overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#2a2a2e] p-6 shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-[#ffb74d]/40 hover:shadow-[0_18px_48px_rgba(0,0,0,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffb74d]/50"
        >
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[#ffb74d]/10 blur-2xl transition-opacity duration-200 group-hover:opacity-100" />
          <div className="relative space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ffb74d] text-[#241a08] shadow-[0_10px_28px_rgba(255,183,77,0.28)]">
                <ClipboardIcon />
              </div>
              <span className="rounded-full border border-[#ffb74d]/30 bg-[#ffb74d]/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#ffcf85]">
                Customer orders
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-bold text-white">
                PreOrder
              </h2>
              <p className="text-sm text-muted">
                Open a customer&apos;s reserved cart, confirm the order, collect
                payment, and hand over a premium printed receipt.
              </p>
            </div>

            <ul className="space-y-2 text-xs text-muted">
              {PREORDER_POINTS.map((point) => (
                <li key={point} className="flex items-center gap-2">
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#ffb74d]/15 text-[#ffcf85]">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="h-2.5 w-2.5"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  </span>
                  {point}
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between border-t border-white/[0.07] pt-4">
              <span className="text-sm font-semibold text-white">
                View customer orders
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#ffb74d]/15 text-[#ffcf85]">
                <ArrowIcon />
              </span>
            </div>
          </div>
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-white/[0.06] bg-[#232327] px-4 py-3 text-[11px] text-muted">
        <span className="font-semibold text-foreground">How stock stays true</span>
        <span>Every sold unit label is marked sold instantly.</span>
        <span className="hidden h-1 w-1 rounded-full bg-white/20 sm:block" />
        <span>Sold labels disappear from Barcodes while the product label remains.</span>
      </div>
    </div>
  );
}

