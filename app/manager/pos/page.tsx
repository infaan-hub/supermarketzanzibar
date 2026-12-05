// Manager POS landing page.
//
// Deliberately minimal: the cashier picks one of the two checkout flows.
// Categories and popular products belong to the storefront / manager POS,
// not this barcode-first terminal.

"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  CameraIcon,
  CheckIcon,
  ClipboardCheckIcon,
} from "@/components/ui/icons";
import { PosHeader, type PosAccent } from "@/components/pos/pos-ui";
import { SupermarketBrand } from "@/components/supermarket/supermarket-brand";
import { cn } from "@/lib/utils";

const INSTORE_POINTS = [
  "Scan every stock label with the camera",
  "Accepted labels beep; duplicates buzz",
  "Barcode-level cart, then payment",
];

const PREORDER_POINTS = [
  "Customer orders waiting at the counter",
  "Confirm the reserved cart",
  "Collect payment and print the receipt",
];

const FLOWS: Array<{
  href: string;
  accent: PosAccent;
  badge: string;
  title: string;
  description: string;
  points: string[];
  actionLabel: string;
  icon: ReactNode;
}> = [
  {
    href: "/manager/pos/camera",
    accent: "green",
    badge: "In-store",
    title: "InStore",
    description:
      "Open the camera and scan each physical unit. The cart totals every label, then takes payment.",
    points: INSTORE_POINTS,
    actionLabel: "Open camera scanner",
    icon: <CameraIcon className="h-6 w-6" />,
  },
  {
    href: "/manager/pos/preorder",
    accent: "amber",
    badge: "Customer orders",
    title: "PreOrder",
    description:
      "Open a customer's reserved cart, confirm the order, collect payment, and hand over the receipt.",
    points: PREORDER_POINTS,
    actionLabel: "View customer orders",
    icon: <ClipboardCheckIcon className="h-6 w-6" />,
  },
];

export default function ManagerPosPage() {
  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-6">
      <PosHeader
        eyebrow="Manager POS"
        title="Choose a checkout flow"
        description="Scan physical barcodes for a walk-in sale, or open a customer preorder and take payment at the counter."
      />

      <SupermarketBrand />
      <div className="grid gap-4 md:grid-cols-2">
        {FLOWS.map((flow) => {
          const amber = flow.accent === "amber";
          return (
            <Link
              key={flow.href}
              href={flow.href}
              className={cn(
                "group rounded-2xl border border-white/[0.08] bg-[#2a2a2e] p-6 transition-colors focus-visible:outline-none focus-visible:ring-2",
                amber
                  ? "hover:border-[#ffb74d]/40 focus-visible:ring-[#ffb74d]/50"
                  : "hover:border-[#4CAF50]/40 focus-visible:ring-primary/50",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <span
                  className={cn(
                    "flex h-12 w-12 items-center justify-center rounded-xl",
                    amber
                      ? "bg-[#ffb74d]/15 text-[#ffcf85]"
                      : "bg-[#4CAF50]/15 text-[#7ed784]",
                  )}
                >
                  {flow.icon}
                </span>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em]",
                    amber
                      ? "bg-[#ffb74d]/10 text-[#ffcf85]"
                      : "bg-[#4CAF50]/10 text-[#7ed784]",
                  )}
                >
                  {flow.badge}
                </span>
              </div>

              <h2 className="mt-5 font-display text-2xl font-semibold text-white">
                {flow.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">
                {flow.description}
              </p>

              <ul className="mt-4 space-y-2 text-xs text-muted">
                {flow.points.map((point) => (
                  <li key={point} className="flex items-center gap-2">
                    <CheckIcon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        amber ? "text-[#ffb74d]" : "text-[#4CAF50]",
                      )}
                    />
                    {point}
                  </li>
                ))}
              </ul>

              <div className="mt-5 flex items-center justify-between border-t border-white/[0.07] pt-4">
                <span className="text-sm font-semibold text-white">
                  {flow.actionLabel}
                </span>
                <ArrowRightIcon
                  className={cn(
                    "h-4 w-4 transition-transform group-hover:translate-x-0.5",
                    amber ? "text-[#ffcf85]" : "text-[#7ed784]",
                  )}
                />
              </div>
            </Link>
          );
        })}
      </div>

      <div className="rounded-xl border border-white/[0.06] bg-[#232327] px-4 py-3 text-[11px] leading-relaxed text-muted">
        <span className="font-semibold text-foreground">
          How stock stays true
        </span>{" "}
        — every sold unit label is marked sold immediately and disappears from
        the barcode viewer.
      </div>
    </div>
  );
}
