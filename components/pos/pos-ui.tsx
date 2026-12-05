// Shared POS workflow UI primitives.
//
// One restrained visual language for every POS screen (Market POS, Manager
// POS, and the shared receipt/payment components): flat charcoal panels,
// a single 16px card radius, hairline borders, no gradients, glow shadows,
// or hover-lift motion. Green is reserved for in-store/primary actions and
// amber for customer preorders.

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type PosAccent = "green" | "amber";

const ACCENT_TEXT: Record<PosAccent, string> = {
  green: "text-primary",
  amber: "text-[#ffb74d]",
};

const ACCENT_SOFT_TEXT: Record<PosAccent, string> = {
  green: "text-[#7ed784]",
  amber: "text-[#ffcf85]",
};

const ACCENT_SOFT_BG: Record<PosAccent, string> = {
  green: "bg-[#4CAF50]/10",
  amber: "bg-[#ffb74d]/10",
};

export function PosHeader({
  eyebrow,
  title,
  description,
  actions,
  accent = "green",
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  accent?: PosAccent;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-end justify-between gap-3",
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        <p
          className={cn(
            "text-[11px] font-semibold uppercase tracking-[0.18em]",
            ACCENT_TEXT[accent],
          )}
        >
          {eyebrow}
        </p>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
          {title}
        </h1>
        {description ? (
          <p className="max-w-2xl text-xs text-muted sm:text-sm">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

export function PosPanel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-white/[0.08] bg-[#2a2a2e]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PosTile({
  label,
  value,
  description,
  valueClassName,
  className,
}: {
  label: string;
  value: ReactNode;
  description?: ReactNode;
  valueClassName?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-white/[0.06] bg-[#232327] px-4 py-3",
        className,
      )}
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
        {label}
      </p>
      <p
        className={cn(
          "mt-1 text-base font-semibold text-foreground",
          valueClassName,
        )}
      >
        {value}
      </p>
      {description ? (
        <p className="mt-0.5 truncate text-xs text-muted">{description}</p>
      ) : null}
    </div>
  );
}

export function PosTotalBar({
  label,
  value,
  accent = "green",
  className,
}: {
  label: string;
  value: ReactNode;
  accent?: PosAccent;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-end justify-between rounded-xl px-4 py-3",
        ACCENT_SOFT_BG[accent],
        className,
      )}
    >
      <span
        className={cn(
          "text-[10px] font-semibold uppercase tracking-[0.14em]",
          ACCENT_SOFT_TEXT[accent],
        )}
      >
        {label}
      </span>
      <span className="font-display text-2xl font-semibold tabular-nums text-white">
        {value}
      </span>
    </div>
  );
}

export function PosAlert({
  kind,
  children,
  className,
}: {
  kind: "success" | "error";
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      role={kind === "error" ? "alert" : "status"}
      aria-live="polite"
      className={cn(
        "rounded-xl border px-4 py-2.5 text-xs font-medium",
        kind === "success"
          ? "border-[#4CAF50]/25 bg-[#4CAF50]/10 text-[#9ae6a1]"
          : "border-danger/25 bg-danger/10 text-[#ff9a97]",
        className,
      )}
    >
      {children}
    </p>
  );
}

export function PosIconChip({
  children,
  accent = "green",
  className,
}: {
  children: ReactNode;
  accent?: PosAccent;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
        accent === "amber"
          ? "bg-[#ffb74d]/15 text-[#ffcf85]"
          : "bg-[#4CAF50]/15 text-[#7ed784]",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function PosQuantityBadge({
  quantity,
  accent,
  className,
}: {
  quantity: number;
  accent?: PosAccent;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold",
        accent === "amber" && "bg-[#ffb74d]/15 text-[#ffcf85]",
        accent === "green" && "bg-[#4CAF50]/15 text-[#7ed784]",
        !accent && "bg-white/[0.08] text-foreground",
        className,
      )}
    >
      ×{quantity}
    </span>
  );
}
