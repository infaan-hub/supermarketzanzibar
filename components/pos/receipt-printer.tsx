"use client";

// Animated receipt printer (adapted for this codebase): a dark printer
// machine with a status screen, and a paper receipt that feeds out with a
// stepped motion while printing. CSS-driven (no motion library); respects
// prefers-reduced-motion. The paper prints cleanly on its own via print CSS.

import * as React from "react";
import { cn } from "@/lib/utils";

export type ReceiptPrinterStage = "processing" | "printing" | "complete";
export type ReceiptFeedMotion = "smooth" | "stepped";

type ReceiptPrinterContextValue = {
  stage: ReceiptPrinterStage;
  shouldMove: boolean;
  feedMotion: ReceiptFeedMotion;
};

const ReceiptPrinterContext =
  React.createContext<ReceiptPrinterContextValue | null>(null);

function useReceiptPrinter(component: string): ReceiptPrinterContextValue {
  const context = React.useContext(ReceiptPrinterContext);
  if (!context) {
    throw new Error(`${component} must be used inside ReceiptPrinter.Root.`);
  }
  return context;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(false);
  React.useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(query.matches);
    const onChange = () => setReduced(query.matches);
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

const receiptToothCount = 40;
const receiptToothDepth = 4;
const receiptToothPoints = Array.from(
  { length: receiptToothCount * 2 },
  (_, index) => {
    const x = 100 - ((index + 1) * 100) / (receiptToothCount * 2);
    const y =
      index % 2 === 0 ? "100%" : `calc(100% - ${receiptToothDepth}px)`;
    return `${x}% ${y}`;
  },
).join(", ");
const receiptClipPath = `polygon(0 0, 100% 0, 100% calc(100% - ${receiptToothDepth}px), ${receiptToothPoints})`;

const statusLabels: Record<ReceiptPrinterStage, string> = {
  processing: "Processing your order",
  printing: "Printing your receipt",
  complete: "Order complete",
};

function ReceiptPrinterRoot({
  "aria-label": ariaLabel = "Receipt printer",
  animate = true,
  feedMotion = "stepped",
  stage,
  className,
  children,
  ...props
}: Omit<React.ComponentPropsWithoutRef<"section">, "children"> & {
  animate?: boolean;
  feedMotion?: ReceiptFeedMotion;
  stage: ReceiptPrinterStage;
  children: React.ReactNode;
}) {
  const shouldReduceMotion = usePrefersReducedMotion();
  const context = React.useMemo<ReceiptPrinterContextValue>(
    () => ({
      stage,
      feedMotion,
      shouldMove: animate && !shouldReduceMotion,
    }),
    [animate, feedMotion, shouldReduceMotion, stage],
  );

  return (
    <ReceiptPrinterContext.Provider value={context}>
      <section
        aria-label={ariaLabel}
        data-stage={stage}
        className={cn(
          "relative isolate flex w-full max-w-[320px] flex-col items-center sm:max-w-sm",
          className,
        )}
        {...props}
      >
        {children}
      </section>
    </ReceiptPrinterContext.Provider>
  );
}

function ReceiptPrinterMachine({
  className,
  children,
  ...props
}: React.ComponentPropsWithoutRef<"div">) {
  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-3xl border border-white/[0.08] bg-[#2a2a2e] p-2.5 pb-7 shadow-[0_20px_36px_-20px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.08)] sm:p-3 sm:pb-8 print:hidden",
        className,
      )}
      {...props}
    >
      {children}
      <div
        aria-hidden="true"
        className="absolute inset-x-6 bottom-3 z-40 h-2 rounded-[0.25rem] border border-black/60 bg-black/60 shadow-inner"
      />
    </div>
  );
}

function ReceiptPrinterHeader({
  className,
  children,
  ...props
}: React.ComponentPropsWithoutRef<"div">) {
  return (
    <div
      className={cn("relative z-10 flex h-11 items-start justify-between", className)}
      {...props}
    >
      {children}
    </div>
  );
}

function ReceiptPrinterScreen({
  className,
  children,
  ...props
}: React.ComponentPropsWithoutRef<"div">) {
  return (
    <div
      className={cn(
        "relative z-10 isolate overflow-hidden rounded-xl border border-white/10 bg-[#141416] p-3 text-white shadow-[inset_0_0_24px_4px_rgba(0,0,0,0.55)] sm:p-4",
        className,
      )}
      {...props}
    >
      <div className="relative z-10">{children}</div>
    </div>
  );
}

function StatusIndicator({ stage }: { stage: ReceiptPrinterStage }) {
  if (stage === "complete") {
    return (
      <span aria-hidden="true" className="grid w-[18px] shrink-0 place-items-center">
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#4CAF50" />
          <path
            d="M8 12.5l2.5 2.5L16 9.5"
            fill="none"
            stroke="#fff"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="block h-[18px] w-[18px] shrink-0 animate-spin rounded-full border-2 border-white/25 border-t-white"
    />
  );
}

function ReceiptPrinterStatus({
  className,
  children,
  ...props
}: Omit<React.ComponentPropsWithoutRef<"div">, "children"> & {
  children?: React.ReactNode;
}) {
  const { stage, shouldMove } = useReceiptPrinter("ReceiptPrinter.Status");

  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)} {...props}>
      <StatusIndicator stage={stage} />
      <div aria-live="polite" role="status" className="grid min-w-0 flex-1 items-center">
        <div
          key={stage}
          className="truncate text-xs leading-none font-medium text-white/80"
          style={
            shouldMove
              ? { animation: "receipt-status-in 0.18s ease-out both" }
              : undefined
          }
        >
          {children ?? statusLabels[stage]}
        </div>
      </div>
    </div>
  );
}

function ReceiptPrinterPaper({
  className,
  style,
  children,
  ...props
}: React.ComponentPropsWithoutRef<"article">) {
  return (
    <article
      className={cn(
        "receipt-paper relative z-10 min-h-56 bg-white px-3.5 pt-4 pb-5 font-mono text-[12px] leading-snug text-black [print-color-adjust:exact] sm:min-h-80 sm:px-6 sm:pt-7 sm:pb-8 sm:text-[13px] lg:text-sm",
        className,
      )}
      style={{
        backgroundColor: "#ffffff",
        color: "#000000",
        clipPath: receiptClipPath,
        ...style,
      }}
      {...props}
    >
      {children}
    </article>
  );
}

function ReceiptPrinterOutput({
  className,
  children,
  ...props
}: React.ComponentPropsWithoutRef<"div">) {
  const { stage, shouldMove, feedMotion } =
    useReceiptPrinter("ReceiptPrinter.Output");
  const isReceiptVisible = stage !== "processing";
  const stepped = feedMotion === "stepped" && stage === "printing" && shouldMove;

  return (
    <div
      className={cn(
        "relative z-10 -mt-4 w-full max-w-full overflow-hidden px-3 print:h-auto print:w-full print:overflow-visible print:px-0 sm:w-[calc(80%+3rem)] sm:px-6",
        className,
      )}
      {...props}
    >
      {isReceiptVisible ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 -top-1 z-20 h-2 bg-black/40 blur-[6px] print:hidden"
        />
      ) : null}

      <div
        aria-hidden={stage !== "complete"}
        className="relative"
        style={
          stage === "printing" && shouldMove && stepped
            ? { animation: "receipt-feed 1.75s linear both" }
            : stage === "printing" && shouldMove
              ? {
                  transform: "translateY(0%)",
                  transition:
                    "transform 1.75s cubic-bezier(0.77,0,0.175,1), opacity 0.16s ease-out",
                }
              : stage === "processing" && shouldMove
                ? { transform: "translateY(calc(-100% + 2px))", opacity: 0 }
                : {
                    transform: "translateY(0%)",
                    opacity: 1,
                    transition:
                      "transform 0.16s ease-out, opacity 0.16s ease-out",
                  }
        }
      >
        {children}
      </div>
    </div>
  );
}

export const ReceiptPrinter = {
  Root: ReceiptPrinterRoot,
  Machine: ReceiptPrinterMachine,
  Header: ReceiptPrinterHeader,
  Screen: ReceiptPrinterScreen,
  Status: ReceiptPrinterStatus,
  Output: ReceiptPrinterOutput,
  Paper: ReceiptPrinterPaper,
};
