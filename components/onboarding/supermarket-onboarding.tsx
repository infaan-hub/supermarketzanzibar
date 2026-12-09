"use client";

// Premium first-run onboarding for the installed app, shown on a
// supermarket's own `/login/<id>` gateway page (Android, iOS, and desktop
// standalone/PWA windows) until finished or skipped for that supermarket:
// 1) Marketplace app icon + intro, 2) animated POS scan-to-receipt
// walkthrough, 3) animated add-product/stock/barcode walkthrough,
// 4) this supermarket's identity with Get Started into the login form.

import * as React from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import {
  ArrowRightIcon,
  BarcodeIcon,
  BellIcon,
  CameraIcon,
  CardIcon,
  CashIcon,
  CheckIcon,
  DownloadIcon,
  MapPinIcon,
  MarketplaceMark,
  MobileMoneyIcon,
  MonitorIcon,
  PackageIcon,
  PhoneIcon,
} from "@/components/ui/icons";
import {
  ONBOARDING_SLIDE_COUNT,
  onboardingProgress,
  onboardingStorageKey,
  shouldShowOnboarding,
} from "@/lib/onboarding";
import { isStandaloneDisplay } from "@/lib/push-client";
import { supermarketLoginUrl } from "@/lib/supermarket-links";
import { cn } from "@/lib/utils";
import type { PublicSupermarket } from "@/types/api";

const POS_SCENES = [
  {
    title: "Scan each product",
    caption:
      "Point the camera at a barcode — the unit lands in the cart instantly.",
  },
  {
    title: "Review the cart",
    caption: "Check quantities and totals before taking payment.",
  },
  {
    title: "Confirm payment",
    caption: "Cash, mobile money, or card — every method settles in seconds.",
  },
  {
    title: "Receipt printed",
    caption: "The till printer feeds out a clean receipt for the customer.",
  },
] as const;

const INVENTORY_SCENES = [
  {
    title: "Add the product",
    caption:
      "Name, category, selling price, and opening stock — all in one form.",
  },
  {
    title: "Top up the stock",
    caption:
      "Add more units any time; the shelf count updates immediately.",
  },
  {
    title: "View its barcodes",
    caption: "Every stock unit gets its own scannable barcode label.",
  },
  {
    title: "Download & print labels",
    caption: "Download print-ready label cards and label the shelf stock.",
  },
] as const;

function useCyclingScene(count: number, intervalMs = 3000) {
  const [scene, setScene] = React.useState(0);
  const [reducedMotion, setReducedMotion] = React.useState(false);

  React.useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  React.useEffect(() => {
    if (reducedMotion) return;
    const id = window.setInterval(
      () => setScene((current) => (current + 1) % count),
      intervalMs,
    );
    return () => window.clearInterval(id);
  }, [count, intervalMs, reducedMotion]);

  return [scene, setScene] as const;
}

function BarcodeBars({
  light = false,
  className,
}: {
  light?: boolean;
  className?: string;
}) {
  const widths = [3, 1, 2, 1, 4, 2, 1, 3, 1, 2, 4, 1, 2, 3, 1, 2, 1, 4, 2, 1, 3, 2];
  return (
    <div
      aria-hidden="true"
      className={cn("flex items-stretch gap-[2px]", className)}
    >
      {widths.map((width, index) => (
        <span
          key={index}
          className={light ? "bg-white" : "bg-black"}
          style={{ width: `${width * 2}px` }}
        />
      ))}
    </div>
  );
}

function SceneDots({
  count,
  index,
  onSelect,
  labelPrefix,
}: {
  count: number;
  index: number;
  onSelect: (index: number) => void;
  labelPrefix: string;
}) {
  return (
    <div className="flex items-center justify-center gap-1.5">
      {Array.from({ length: count }, (_, dot) => (
        <button
          key={dot}
          type="button"
          aria-label={`${labelPrefix} step ${dot + 1}`}
          aria-current={dot === index ? "true" : undefined}
          onClick={() => onSelect(dot)}
          className={cn(
            "h-2 cursor-pointer rounded-full transition-all duration-300",
            dot === index ? "w-7 bg-[#4CAF50]" : "w-2 bg-white/25 hover:bg-white/50",
          )}
        />
      ))}
    </div>
  );
}

function PhoneFrame({
  title,
  supermarketName,
  children,
}: {
  title: string;
  supermarketName: string;
  children: React.ReactNode;
}) {
  return (
    <figure className="w-full max-w-[320px] rounded-[2rem] border border-white/15 bg-[#10150f]/80 p-2 shadow-[0_24px_50px_rgba(0,0,0,0.45)] backdrop-blur-xl">
      <div className="flex h-[430px] flex-col overflow-hidden rounded-[1.6rem] bg-[#121712]">
        <div
          aria-hidden="true"
          className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4"
        >
          <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-white">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#4CAF50]" />
            <span className="truncate">{supermarketName}</span>
          </span>
          <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white/80 uppercase">
            {title}
          </span>
        </div>
        <div aria-hidden="true" className="flex min-h-0 flex-1 flex-col">
          {children}
        </div>
      </div>
    </figure>
  );
}

function MockField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold tracking-wide text-white/50 uppercase">
        {label}
      </p>
      <p className="mt-1 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-2 text-xs font-medium text-white">
        {value}
      </p>
    </div>
  );
}

function PosScanScene() {
  return (
    <div className="onboarding-scene-in flex flex-1 flex-col p-4">
      <div className="relative mx-auto mt-4 h-48 w-full max-w-[240px] overflow-hidden rounded-2xl border border-white/15 bg-black/60">
        <span className="absolute top-3 left-3 h-6 w-6 border-t-2 border-l-2 border-[#4CAF50]" />
        <span className="absolute top-3 right-3 h-6 w-6 border-t-2 border-r-2 border-[#4CAF50]" />
        <span className="absolute bottom-3 left-3 h-6 w-6 border-b-2 border-l-2 border-[#4CAF50]" />
        <span className="absolute right-3 bottom-3 h-6 w-6 border-r-2 border-b-2 border-[#4CAF50]" />
        <BarcodeBars
          light
          className="absolute inset-x-10 top-1/2 h-14 -translate-y-1/2 justify-center"
        />
        <span className="onboarding-scanline absolute inset-x-6 top-[18%] h-0.5 bg-[#4CAF50] shadow-[0_0_14px_2px_rgba(76,175,80,0.8)]" />
      </div>
      <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[11px] text-white/50">
        <CameraIcon className="h-3.5 w-3.5" />
        Point the camera at a barcode
      </p>
      <div className="onboarding-pop mt-4 flex items-center gap-3 rounded-2xl border border-[#4CAF50]/40 bg-[#4CAF50]/15 p-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#4CAF50] text-white">
          <CheckIcon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-white">
            Cup Cake
          </span>
          <span className="block text-[11px] text-white/60">
            Added to cart · ×1
          </span>
        </span>
        <span className="text-sm font-bold text-white tabular-nums">
          TSh 2,000
        </span>
      </div>
    </div>
  );
}

function PosCartScene() {
  const rows = [
    { name: "Cup Cake", qty: "×2", total: "TSh 4,000" },
    { name: "Soda 500ml", qty: "×1", total: "TSh 1,500" },
  ];
  return (
    <div className="onboarding-scene-in flex flex-1 flex-col p-4">
      <div className="space-y-2">
        {rows.map((row) => (
          <div
            key={row.name}
            className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2.5"
          >
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-white">
              {row.name}
            </span>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
              {row.qty}
            </span>
            <span className="text-sm font-semibold text-white tabular-nums">
              {row.total}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-4 space-y-1.5 text-xs text-white/60">
        <p className="flex justify-between">
          <span>Subtotal</span>
          <span className="tabular-nums">TSh 5,500</span>
        </p>
        <p className="flex justify-between text-sm font-bold text-white">
          <span>Total</span>
          <span className="tabular-nums">TSh 5,500</span>
        </p>
      </div>
      <div className="mt-auto rounded-full bg-[#4CAF50] py-3 text-center text-sm font-bold text-white shadow-lg shadow-green-950/50">
        Checkout · TSh 5,500
      </div>
    </div>
  );
}

function PosPaymentScene() {
  const methods = [
    { label: "Cash", icon: <CashIcon className="h-4 w-4" />, selected: true },
    {
      label: "Mobile money",
      icon: <MobileMoneyIcon className="h-4 w-4" />,
      selected: false,
    },
    { label: "Card", icon: <CardIcon className="h-4 w-4" />, selected: false },
  ];
  return (
    <div className="onboarding-scene-in flex flex-1 flex-col p-4">
      <p className="text-center text-[11px] font-semibold tracking-wide text-white/50 uppercase">
        Amount to pay
      </p>
      <p className="mt-1 text-center font-display text-3xl font-bold text-white tabular-nums">
        TSh 5,500
      </p>
      <div className="mt-5 space-y-2">
        {methods.map((method) => (
          <div
            key={method.label}
            className={cn(
              "flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-medium",
              method.selected
                ? "border-[#4CAF50] bg-[#4CAF50]/15 text-white"
                : "border-white/10 bg-white/[0.04] text-white/70",
            )}
          >
            <span
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-lg",
                method.selected
                  ? "bg-[#4CAF50] text-white"
                  : "bg-white/10 text-white/70",
              )}
            >
              {method.icon}
            </span>
            <span className="flex-1">{method.label}</span>
            {method.selected && <CheckIcon className="h-4 w-4 text-[#81c784]" />}
          </div>
        ))}
      </div>
      <div className="onboarding-pop mt-auto rounded-full bg-[#4CAF50] py-3 text-center text-sm font-bold text-white shadow-lg shadow-green-950/50">
        Confirm payment
      </div>
    </div>
  );
}

function PosReceiptScene({ supermarket }: { supermarket: PublicSupermarket }) {
  const detail = [supermarket.location, supermarket.phone]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="onboarding-scene-in flex flex-1 flex-col px-4 pt-5 pb-4">
      <div className="mx-auto mb-2 h-2 w-40 rounded-full bg-black/60" aria-hidden="true" />
      <div className="receipt-paper mx-auto w-full max-w-[230px] bg-white px-4 py-4 text-center font-mono text-[11px] leading-snug text-black shadow-[0_18px_36px_rgba(0,0,0,0.45)]">
        <p className="text-sm font-bold">{supermarket.name}</p>
        {detail ? <p className="mt-0.5 text-[10px]">{detail}</p> : null}
        <p className="mt-3 font-bold">Payment received</p>
        <span className="mt-2 inline-block rounded border border-black px-2 py-0.5 text-[9px] font-bold tracking-[0.18em] uppercase">
          Paid
        </span>
        <div className="mt-4 space-y-1.5 text-left">
          <p className="flex justify-between">
            <span>×2 Cup Cake</span>
            <span className="tabular-nums">TSh 4,000</span>
          </p>
          <p className="flex justify-between">
            <span>×1 Soda 500ml</span>
            <span className="tabular-nums">TSh 1,500</span>
          </p>
        </div>
        <p className="mt-3 flex justify-between border-t border-dashed border-black/40 pt-2 text-[12px] font-bold">
          <span>Total paid</span>
          <span className="tabular-nums">TSh 5,500</span>
        </p>
        <p className="mt-3 text-[9px]">Thank you for shopping with us!</p>
      </div>
      <p className="onboarding-pop mt-auto flex items-center justify-center gap-1.5 text-center text-[11px] font-medium text-[#81c784]">
        <CheckIcon className="h-3.5 w-3.5" />
        Receipt ready to print or share
      </p>
    </div>
  );
}

function PosTutorial({ supermarket }: { supermarket: PublicSupermarket }) {
  const [scene, setScene] = useCyclingScene(POS_SCENES.length, 3000);
  const current = POS_SCENES[scene] ?? POS_SCENES[0];

  return (
    <div className="flex flex-col items-center gap-4">
      <PhoneFrame title="POS" supermarketName={supermarket.name}>
        {scene === 0 ? (
          <PosScanScene />
        ) : scene === 1 ? (
          <PosCartScene />
        ) : scene === 2 ? (
          <PosPaymentScene />
        ) : (
          <PosReceiptScene supermarket={supermarket} />
        )}
      </PhoneFrame>
      <div className="min-h-14 text-center">
        <p className="text-sm font-semibold text-white">{current?.title}</p>
        <p className="mx-auto mt-0.5 max-w-sm text-xs leading-relaxed text-white/60">
          {current?.caption}
        </p>
      </div>
      <SceneDots
        count={POS_SCENES.length}
        index={scene}
        onSelect={setScene}
        labelPrefix="POS tutorial"
      />
    </div>
  );
}

function InventoryAddProductScene() {
  return (
    <div className="onboarding-scene-in flex flex-1 flex-col gap-3 p-4">
      <MockField label="Product name" value="Cup Cake" />
      <MockField label="Category" value="Groceries" />
      <div className="grid grid-cols-2 gap-2">
        <MockField label="Selling price" value="TSh 2,000" />
        <MockField label="Opening stock" value="24 units" />
      </div>
      <div className="mt-auto rounded-full bg-[#4CAF50] py-3 text-center text-sm font-bold text-white shadow-lg shadow-green-950/50">
        Save product
      </div>
    </div>
  );
}

function InventoryAddStockScene() {
  return (
    <div className="onboarding-scene-in flex flex-1 flex-col p-4">
      <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3">
        <p className="text-sm font-semibold text-white">Cup Cake</p>
        <p className="mt-0.5 text-[11px] text-white/55">
          Current stock ·{" "}
          <span className="font-bold text-white tabular-nums">24 units</span>
        </p>
      </div>
      <p className="mt-5 text-center text-[11px] font-semibold tracking-wide text-white/50 uppercase">
        Add stock
      </p>
      <div className="mt-2 flex items-center justify-center gap-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 text-lg font-bold text-white">
          −
        </span>
        <span className="font-display text-3xl font-bold text-white tabular-nums">
          12
        </span>
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#4CAF50] text-lg font-bold text-white">
          +
        </span>
      </div>
      <div className="onboarding-pop mt-5 flex items-center justify-center gap-2 rounded-xl border border-[#4CAF50]/40 bg-[#4CAF50]/15 px-3 py-2.5 text-sm font-semibold text-white">
        <CheckIcon className="h-4 w-4 text-[#81c784]" />
        Stock updated · 36 units
      </div>
      <div className="mt-auto rounded-full bg-[#4CAF50] py-3 text-center text-sm font-bold text-white shadow-lg shadow-green-950/50">
        Add 12 units
      </div>
    </div>
  );
}

function InventoryBarcodeScene() {
  return (
    <div className="onboarding-scene-in flex flex-1 flex-col p-4">
      <div className="barcode-paper rounded-2xl bg-white p-4 text-center shadow-lg">
        <p className="text-sm font-bold text-black">Cup Cake</p>
        <BarcodeBars className="mt-3 h-14 justify-center" />
        <p className="mt-2 font-mono text-[11px] font-semibold text-black">
          2600000000241
        </p>
      </div>
      <p className="mt-3 text-center text-[11px] text-white/50">
        One unique barcode per stock unit
      </p>
      <div className="mt-auto grid grid-cols-2 gap-2">
        <span className="flex items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] py-2.5 text-xs font-semibold text-white">
          <BarcodeIcon className="h-3.5 w-3.5" />
          View
        </span>
        <span className="flex items-center justify-center gap-1.5 rounded-full bg-[#4CAF50] py-2.5 text-xs font-semibold text-white">
          <DownloadIcon className="h-3.5 w-3.5" />
          Download PDF
        </span>
      </div>
    </div>
  );
}

function InventoryPdfScene() {
  return (
    <div className="onboarding-scene-in flex flex-1 flex-col p-4">
      <div className="barcode-paper rounded-2xl bg-white p-3 shadow-lg">
        <div className="grid grid-cols-2 gap-2">
          {[0, 1, 2, 3].map((label) => (
            <div
              key={label}
              className="rounded-lg border border-black/10 px-2 py-2 text-center"
            >
              <p className="truncate text-[9px] font-bold text-black">
                Cup Cake
              </p>
              <BarcodeBars className="mt-1 h-6 justify-center" />
              <p className="mt-1 font-mono text-[8px] text-black">
                260000000024{label + 1}
              </p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-center text-[9px] font-semibold tracking-wide text-black/60 uppercase">
          100 × 62 mm · one label per page
        </p>
      </div>
      <div className="onboarding-pop mt-4 flex items-center gap-2.5 rounded-xl border border-[#4CAF50]/40 bg-[#4CAF50]/15 px-3 py-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#4CAF50] text-white">
          <CheckIcon className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-xs font-semibold text-white">
            labels-cup-cake.pdf
          </span>
          <span className="block text-[11px] text-white/60">
            Downloaded · ready to print
          </span>
        </span>
      </div>
      <p className="mt-auto text-center text-[11px] text-white/50">
        Stick the labels on the shelf stock — scans stay accurate.
      </p>
    </div>
  );
}

function InventoryTutorial({ supermarket }: { supermarket: PublicSupermarket }) {
  const [scene, setScene] = useCyclingScene(INVENTORY_SCENES.length, 3200);
  const current = INVENTORY_SCENES[scene] ?? INVENTORY_SCENES[0];

  return (
    <div className="flex flex-col items-center gap-4">
      <PhoneFrame title="Inventory" supermarketName={supermarket.name}>
        {scene === 0 ? (
          <InventoryAddProductScene />
        ) : scene === 1 ? (
          <InventoryAddStockScene />
        ) : scene === 2 ? (
          <InventoryBarcodeScene />
        ) : (
          <InventoryPdfScene />
        )}
      </PhoneFrame>
      <div className="min-h-14 text-center">
        <p className="text-sm font-semibold text-white">{current?.title}</p>
        <p className="mx-auto mt-0.5 max-w-sm text-xs leading-relaxed text-white/60">
          {current?.caption}
        </p>
      </div>
      <SceneDots
        count={INVENTORY_SCENES.length}
        index={scene}
        onSelect={setScene}
        labelPrefix="Inventory tutorial"
      />
    </div>
  );
}

function SlideCopy({
  eyebrow,
  title,
  description,
  points,
}: {
  eyebrow: string;
  title: string;
  description: string;
  points: string[];
}) {
  return (
    <div>
      <p className="text-[11px] font-bold tracking-[0.24em] text-[#81c784] uppercase">
        {eyebrow}
      </p>
      <h2 className="mt-3 font-display text-3xl leading-tight font-bold text-white sm:text-4xl">
        {title}
      </h2>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-white/70 sm:text-base">
        {description}
      </p>
      <ul className="mt-6 space-y-3">
        {points.map((point) => (
          <li key={point} className="flex items-start gap-3 text-sm text-white/80">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#4CAF50]/20 text-[#81c784]">
              <CheckIcon className="h-3 w-3" />
            </span>
            <span>{point}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

export function SupermarketOnboarding({
  supermarket,
}: {
  supermarket: PublicSupermarket;
}) {
  const { user } = useAuth();
  const [visible, setVisible] = React.useState(false);
  const [slide, setSlide] = React.useState(0);

  const loginUrl = React.useMemo(() => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://infaanmarketplace.vercel.app";
    return supermarketLoginUrl(origin, supermarket.id);
  }, [supermarket.id]);

  const finish = React.useCallback(() => {
    try {
      window.localStorage.setItem(onboardingStorageKey(supermarket.id), "1");
    } catch {
      // Storage unavailable (private mode) — just close for this session.
    }
    setVisible(false);
  }, [supermarket.id]);

  React.useEffect(() => {
    if (user) return;
    let completed = false;
    try {
      completed =
        window.localStorage.getItem(onboardingStorageKey(supermarket.id)) ===
        "1";
    } catch {
      completed = false;
    }
    if (
      shouldShowOnboarding({ standalone: isStandaloneDisplay(), completed })
    ) {
      setVisible(true);
    }
  }, [supermarket.id, user]);

  React.useEffect(() => {
    if (!visible) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish();
      if (event.key === "ArrowRight")
        setSlide((current) => Math.min(current + 1, ONBOARDING_SLIDE_COUNT - 1));
      if (event.key === "ArrowLeft")
        setSlide((current) => Math.max(current - 1, 0));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [visible, finish]);

  if (!visible) return null;

  const nextSlide = () =>
    setSlide((current) => Math.min(current + 1, ONBOARDING_SLIDE_COUNT - 1));
  const detailParts = [supermarket.location, supermarket.phone].filter(Boolean);

  return createPortal(
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[#060d08] print:hidden"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden print:hidden"
      >
        <div className="absolute -top-40 -left-32 h-96 w-96 rounded-full bg-[#4CAF50]/25 blur-3xl" />
        <div className="absolute -right-32 -bottom-40 h-96 w-96 rounded-full bg-amber-400/15 blur-3xl" />
        <div className="absolute top-1/3 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-emerald-300/10 blur-3xl" />
      </div>
      <div
        className="fixed inset-0 z-[100] overflow-y-auto print:hidden"
        role="dialog"
        aria-modal="true"
        aria-label={`Welcome to ${supermarket.name}`}
      >
        <div className="relative flex min-h-dvh items-center justify-center p-3 py-6 sm:p-6">
          <section className="w-full max-w-5xl rounded-[2rem] border border-white/15 bg-white/[0.08] shadow-[0_30px_80px_rgba(0,0,0,0.55)] backdrop-blur-2xl">
            <div className="flex items-center justify-between gap-4 px-5 pt-5 sm:px-8">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FCFAEE]">
                  <MarketplaceMark className="h-5 w-auto max-w-[80%]" />
                </span>
                <span className="truncate font-display text-sm font-bold text-white">
                  Marketplace <span className="text-[#81c784]">Zanzibar</span>
                </span>
              </div>
              {slide < ONBOARDING_SLIDE_COUNT - 1 ? (
                <button
                  type="button"
                  onClick={finish}
                  className="shrink-0 cursor-pointer rounded-full border border-white/15 bg-white/[0.06] px-4 py-1.5 text-xs font-semibold text-white/85 transition-colors hover:bg-white/[0.14] hover:text-white"
                >
                  Skip
                </button>
              ) : (
                <span className="max-w-40 shrink-0 truncate text-[10px] font-bold tracking-[0.18em] text-white/45 uppercase">
                  {supermarket.name}
                </span>
              )}
            </div>

            <div className="px-5 pt-4 sm:px-8">
              <div
                className="h-1.5 overflow-hidden rounded-full bg-white/10"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={onboardingProgress(slide)}
                aria-label={`Onboarding progress, step ${slide + 1} of ${ONBOARDING_SLIDE_COUNT}`}
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#2e7d32] to-[#81c784] transition-[width] duration-500 ease-out"
                  style={{ width: `${onboardingProgress(slide)}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] font-semibold tracking-wide text-white/45 uppercase">
                <span>
                  Step {slide + 1} of {ONBOARDING_SLIDE_COUNT}
                </span>
                <span className="max-w-[55%] truncate">{supermarket.name}</span>
              </div>
            </div>

            <div key={slide} className="onboarding-slide-in px-5 py-6 sm:px-8 sm:py-8">
              {slide === 0 && (
                <div className="flex flex-col items-center text-center">
                  <div className="onboarding-float relative">
                    <div
                      aria-hidden="true"
                      className="absolute -inset-7 rounded-full bg-[#4CAF50]/30 blur-2xl"
                    />
                    <Image
                      src="/icon-512.png"
                      alt="Marketplace Zanzibar app icon"
                      width={512}
                      height={512}
                      priority
                      className="relative h-28 w-28 rounded-[26%] border border-white/25 shadow-2xl sm:h-36 sm:w-36"
                    />
                  </div>
                  <p className="mt-8 text-[11px] font-bold tracking-[0.3em] text-[#81c784] uppercase">
                    Marketplace Zanzibar
                  </p>
                  <h2 className="mt-3 font-display text-3xl leading-tight font-bold text-white sm:text-4xl">
                    Your supermarket,
                    <br />
                    in your pocket
                  </h2>
                  <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/70 sm:text-base">
                    Welcome to{" "}
                    <strong className="font-semibold text-white">
                      {supermarket.name}
                    </strong>{" "}
                    on Marketplace — sell at the till, keep every unit
                    counted, print barcode labels, and follow sales from one
                    fast staff app.
                  </p>
                  <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
                    {[
                      {
                        icon: <MonitorIcon className="h-4 w-4" />,
                        label: "POS checkout",
                      },
                      {
                        icon: <PackageIcon className="h-4 w-4" />,
                        label: "Stock & barcodes",
                      },
                      {
                        icon: <BellIcon className="h-4 w-4" />,
                        label: "Instant alerts",
                      },
                    ].map((chip) => (
                      <span
                        key={chip.label}
                        className="flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3.5 py-1.5 text-xs font-semibold text-white/85 backdrop-blur"
                      >
                        <span className="text-[#81c784]">{chip.icon}</span>
                        {chip.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {slide === 1 && (
                <div className="grid items-center gap-8 lg:grid-cols-2">
                  <SlideCopy
                    eyebrow="Point of sale"
                    title="Sell in seconds, scan to receipt"
                    description={`The complete till workflow for ${supermarket.name} — from the first scan to the printed receipt in four quick moves.`}
                    points={[
                      "Camera scanning adds each barcode unit to the cart",
                      "Cash, mobile money, or card — confirm in one tap",
                      "The receipt printer closes every sale cleanly",
                    ]}
                  />
                  <PosTutorial supermarket={supermarket} />
                </div>
              )}

              {slide === 2 && (
                <div className="grid items-center gap-8 lg:grid-cols-2">
                  <SlideCopy
                    eyebrow="Inventory"
                    title="Products, stock & barcode labels"
                    description={`Build ${supermarket.name}'s catalogue once, then keep shelves accurate as stock moves in and out.`}
                    points={[
                      "Add a product with its opening stock in one form",
                      "Top up units any time — counts update instantly",
                      "View or download print-ready barcode label cards",
                    ]}
                  />
                  <InventoryTutorial supermarket={supermarket} />
                </div>
              )}

              {slide === 3 && (
                <div className="flex flex-col items-center text-center">
                  {supermarket.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={supermarket.image_url}
                      alt=""
                      className="h-28 w-28 rounded-full object-cover shadow-2xl ring-4 ring-white/20 sm:h-32 sm:w-32"
                    />
                  ) : (
                    <span className="flex h-28 w-28 items-center justify-center rounded-full bg-gradient-to-br from-[#4CAF50] to-[#2e7d32] font-display text-4xl font-bold text-white shadow-2xl ring-4 ring-white/20 sm:h-32 sm:w-32">
                      {initialsOf(supermarket.name)}
                    </span>
                  )}
                  <h2 className="mt-6 font-display text-3xl leading-tight font-bold text-white sm:text-4xl">
                    {supermarket.name}
                  </h2>
                  {detailParts.length > 0 && (
                    <div className="mt-3 space-y-1.5 text-sm text-white/70">
                      {supermarket.location ? (
                        <p className="flex items-center justify-center gap-2">
                          <MapPinIcon className="h-4 w-4 shrink-0 text-[#81c784]" />
                          {supermarket.location}
                        </p>
                      ) : null}
                      {supermarket.phone ? (
                        <p className="flex items-center justify-center gap-2">
                          <PhoneIcon className="h-4 w-4 shrink-0 text-[#81c784]" />
                          {supermarket.phone}
                        </p>
                      ) : null}
                    </div>
                  )}
                  <p className="mt-3 text-sm text-white/50">
                    Manager and marketmaster sign-in for this supermarket
                  </p>
                  <Button
                    size="lg"
                    className="mt-7 w-full max-w-sm"
                    onClick={finish}
                  >
                    Get Started
                    <ArrowRightIcon className="h-4 w-4" />
                  </Button>
                  <p className="mt-4 max-w-full break-all font-mono text-[11px] leading-relaxed text-white/45">
                    {loginUrl}
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-white/10 px-5 py-4 sm:px-8">
              <div className="flex items-center gap-1.5">
                {Array.from({ length: ONBOARDING_SLIDE_COUNT }, (_, dot) => (
                  <button
                    key={dot}
                    type="button"
                    aria-label={`Go to slide ${dot + 1}`}
                    aria-current={dot === slide ? "true" : undefined}
                    onClick={() => setSlide(dot)}
                    className={cn(
                      "h-2 cursor-pointer rounded-full transition-all duration-300",
                      dot === slide
                        ? "w-8 bg-[#4CAF50]"
                        : "w-2 bg-white/25 hover:bg-white/50",
                    )}
                  />
                ))}
              </div>
              {slide < ONBOARDING_SLIDE_COUNT - 1 ? (
                <button
                  type="button"
                  onClick={nextSlide}
                  aria-label="Next slide"
                  className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#4CAF50] text-white shadow-lg shadow-green-950/50 transition hover:bg-[#43a047] active:scale-95"
                >
                  <ArrowRightIcon className="h-5 w-5" />
                </button>
              ) : (
                <span className="text-xs font-medium text-white/50">
                  You are all set
                </span>
              )}
            </div>
          </section>
        </div>
      </div>
    </>,
    document.body,
  );
}
