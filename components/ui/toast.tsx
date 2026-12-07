"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { CheckIcon, CloseIcon } from "@/components/ui/icons";

export type ToastKind = "success" | "error" | "info";

interface ToastItem {
  id: number;
  title: string;
  kind: ToastKind;
}

interface ToastApi {
  toast: (title: string, kind?: ToastKind) => void;
  success: (title: string) => void;
  error: (title: string) => void;
}

const ToastContext = React.createContext<ToastApi | null>(null);

/**
 * Transient confirmations for the actor who just performed an action
 * (saved, posted, confirmed). Persistent actionable alerts live in the
 * notification bell instead — toasts never create bell rows.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const counterRef = React.useRef(0);

  const dismiss = React.useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const toast = React.useCallback(
    (title: string, kind: ToastKind = "success") => {
      counterRef.current += 1;
      const id = counterRef.current;
      setToasts((current) => [...current.slice(-3), { id, title, kind }]);
      window.setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );

  const value = React.useMemo<ToastApi>(
    () => ({
      toast,
      success: (title) => toast(title, "success"),
      error: (title) => toast(title, "error"),
    }),
    [toast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[100] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 print:hidden"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            className={cn(
              "pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-3 shadow-card",
              item.kind === "error"
                ? "border-danger/30 bg-danger-soft text-danger"
                : item.kind === "info"
                  ? "border-border bg-white text-foreground"
                  : "border-success/25 bg-success-soft text-success",
            )}
          >
            <span className="mt-0.5 shrink-0">
              <CheckIcon className="h-4 w-4" />
            </span>
            <p className="min-w-0 flex-1 text-sm font-medium">{item.title}</p>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismiss(item.id)}
              className="shrink-0 cursor-pointer p-0.5 opacity-70 hover:opacity-100"
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used inside <ToastProvider />.");
  }
  return ctx;
}
