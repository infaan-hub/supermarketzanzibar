// Manager POS landing page.
//
// Barcode-first terminal: the cashier opens the camera scanner and scans
// the physical stock label on each unit.

"use client";

import Link from "next/link";
import {
  ArrowRightIcon,
  CameraIcon,
  CheckIcon,
} from "@/components/ui/icons";
import { PosHeader } from "@/components/pos/pos-ui";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";

const INSTORE_POINTS = [
  "Scan every stock label with the camera",
  "Accepted labels beep; duplicates buzz",
  "Barcode-level cart, then payment",
];

export default function ManagerPosPage() {
  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6">
      <PosHeader
        eyebrow="Manager POS"
        title="In-store checkout"
        description="Open the camera scanner and scan the physical barcode on each unit for a walk-in sale."
      />

      <SupermarketBrand />
      <div className="max-w-[560px]">
        <Link
          href="/manager/pos/camera"
          className="group block rounded-2xl border border-white/[0.08] bg-[#2a2a2e] p-6 transition-colors hover:border-[#4CAF50]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#4CAF50]/15 text-[#7ed784]">
              <CameraIcon className="h-6 w-6" />
            </span>
            <span className="rounded-full bg-[#4CAF50]/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7ed784]">
              In-store
            </span>
          </div>

          <h2 className="mt-5 font-display text-2xl font-semibold text-white">
            InStore
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            Open the camera and scan each physical unit. The cart totals
            every label, then takes payment.
          </p>

          <ul className="mt-4 space-y-2 text-xs text-muted">
            {INSTORE_POINTS.map((point) => (
              <li key={point} className="flex items-center gap-2">
                <CheckIcon className="h-3.5 w-3.5 shrink-0 text-[#4CAF50]" />
                {point}
              </li>
            ))}
          </ul>

          <div className="mt-5 flex items-center justify-between border-t border-white/[0.07] pt-4">
            <span className="text-sm font-semibold text-white">
              Open camera scanner
            </span>
            <ArrowRightIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5 text-[#7ed784]" />
          </div>
        </Link>
      </div>

      <div className="rounded-xl border border-white/[0.06] bg-[#232327] px-4 py-3 text-[11px] leading-relaxed text-muted">
        <span className="font-semibold text-foreground">
          How stock stays true
        </span>{" "}
        — every sold unit label is marked sold immediately and disappears
        from the barcode viewer.
      </div>
    </div>
  );
}
