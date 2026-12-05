// Shared payment-method picker for the Market POS in-store and preorder flows.

"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { BankIcon, CardIcon, CashIcon, MobileMoneyIcon } from "@/components/ui/icons";
import type { MarketPosPaymentMethod } from "@/hooks/useMarketPosCart";

export const MARKET_POS_PAYMENT_METHODS: Array<{
  value: MarketPosPaymentMethod;
  label: string;
  hint: string;
  icon: ReactNode;
}> = [
  { value: "cash", label: "Cash", hint: "Counter cash", icon: <CashIcon className="h-5 w-5" /> },
  {
    value: "mobile_money",
    label: "Mobile money",
    hint: "M-Pesa / Tigo",
    icon: <MobileMoneyIcon className="h-5 w-5" />,
  },
  { value: "card", label: "Card", hint: "Terminal", icon: <CardIcon className="h-5 w-5" /> },
  {
    value: "bank_transfer",
    label: "Bank",
    hint: "Transfer",
    icon: <BankIcon className="h-5 w-5" />,
  },
];

export function MarketPosPaymentMethodPicker({
  value,
  onChange,
  disabled = false,
  accent = "green",
}: {
  value: MarketPosPaymentMethod;
  onChange: (method: MarketPosPaymentMethod) => void;
  disabled?: boolean;
  accent?: "green" | "amber";
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {MARKET_POS_PAYMENT_METHODS.map((method) => {
        const active = value === method.value;
        return (
          <button
            key={method.value}
            type="button"
            onClick={() => onChange(method.value)}
            disabled={disabled}
            aria-pressed={active}
            className={cn(
              "rounded-2xl border px-3 py-3 text-left transition-all duration-150 disabled:opacity-50",
              active
                ? accent === "amber"
                  ? "border-[#ffb74d]/50 bg-[#ffb74d]/15 shadow-[0_0_0_1px_rgba(255,183,77,0.25)]"
                  : "border-[#4CAF50]/50 bg-[#4CAF50]/15 shadow-[0_0_0_1px_rgba(76,175,80,0.25)]"
                : "border-white/[0.08] bg-[#232327] hover:border-white/20",
            )}
          >
            <span className="text-lg" aria-hidden="true">
              {method.icon}
            </span>
            <p
              className={cn(
                "mt-1 text-xs font-semibold",
                active
                  ? accent === "amber"
                    ? "text-[#ffcf85]"
                    : "text-[#9ae6a1]"
                  : "text-foreground",
              )}
            >
              {method.label}
            </p>
            <p className="text-[10px] text-muted">{method.hint}</p>
          </button>
        );
      })}
    </div>
  );
}
