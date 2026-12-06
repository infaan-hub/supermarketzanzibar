"use client";

import Link from "next/link";
import { ArrowLeftIcon, SupermarketLogoIcon } from "@/components/ui/icons";
import { cn } from "@/lib/utils";
import type { Supermarket } from "@/types/api";

export type ManagementSection =
  | "overview"
  | "products"
  | "categories"
  | "stock";

/**
 * Shared header for the per-supermarket management area: brand row plus
 * section tabs (Overview / Products / Categories) for one supermarket.
 */
export function ManagementStoreHeader({
  supermarket,
  section,
}: {
  supermarket: Supermarket;
  section: ManagementSection;
}) {
  const tabs: Array<{ key: ManagementSection; label: string; href: string }> =
    [
      {
        key: "overview",
        label: "Overview",
        href: `/admin/management/${supermarket.id}`,
      },
      {
        key: "products",
        label: "Products",
        href: `/admin/management/${supermarket.id}/product`,
      },
      {
        key: "categories",
        label: "Categories",
        href: `/admin/management/${supermarket.id}/category`,
      },
      {
        key: "stock",
        label: "Stock movements",
        href: `/admin/management/${supermarket.id}/stock`,
      },
    ];

  return (
    <div className="space-y-4">
      <Link
        href="/admin/management"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition-colors hover:text-foreground"
      >
        <ArrowLeftIcon className="h-3.5 w-3.5" />
        All supermarkets
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        {supermarket.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={supermarket.image_url}
            alt=""
            className="h-12 w-12 rounded-lg object-cover"
          />
        ) : (
          <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-surface-subtle text-muted">
            <SupermarketLogoIcon className="h-6 w-6" />
          </span>
        )}
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
            {supermarket.name}
          </h1>
          <p className="text-xs text-muted sm:text-sm">
            {[supermarket.location, supermarket.phone]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </div>

      <nav
        aria-label="Supermarket management sections"
        className="flex flex-wrap gap-1.5 border-b border-border pb-3"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={section === tab.key ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
              section === tab.key
                ? "bg-primary text-white"
                : "bg-white/[0.06] text-muted hover:text-white",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
