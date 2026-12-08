// Shared receipt view for the in-store POS checkout flows.
//
// The receipt is presented on an animated receipt printer: a dark machine
// with a status screen feeds the paper receipt out while printing, then it
// settles at "complete". Printing outputs only the paper receipt.

"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  ArrowRightIcon,
  MarketplaceMark,
  ShareIcon,
} from "@/components/ui/icons";
import { createReceiptImageBlob } from "@/lib/receipt-image";
import { PosHeader } from "@/components/pos/pos-ui";
import {
  ReceiptPrinter,
  type ReceiptPrinterStage,
} from "@/components/pos/receipt-printer";
import { useStoreSettings } from "@/hooks/useStoreSettings";
import {
  formatBusinessDateTime,
  formatMoney,
  paymentMethodLabel,
} from "@/lib/format";

export interface MarketPosReceiptItem {
  productName: string;
  quantity: number;
  price?: number;
  total: number;
}

export interface MarketPosReceiptData {
  saleId: string;
  controlNumber: string;
  customerFullName?: string;
  customerEmail?: string;
  subtotal: number;
  discount?: number;
  /** Delivery fee included in the grand total, when applicable. */
  deliveryFee?: number;
  grandTotal: number;
  items: MarketPosReceiptItem[];
  paymentMethod: string;
  paymentStatus?: string;
  createdAt: string;
}

export interface MarketPosReceiptProps {
  receipt: MarketPosReceiptData;
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
  newSaleHref?: string;
  newSaleLabel?: string;
  /** Supermarket assigned to the cashier; branded on the receipt when set. */
  supermarket?: {
    name: string;
    location: string;
    phone: string;
    image_url?: string | null;
  } | null;
}

export function MarketPosReceipt({
  receipt,
  title = "Receipt",
  description = "Payment confirmed. The receipt is ready for printing or sharing.",
  backHref = "/market/pos",
  backLabel = "Back to POS",
  newSaleHref = "/market/pos/camera",
  newSaleLabel = "New sale",
  supermarket,
}: MarketPosReceiptProps) {
  const { settings } = useStoreSettings();
  const toast = useToast();
  const [sharing, setSharing] = React.useState(false);
  const [stage, setStage] = React.useState<ReceiptPrinterStage>("processing");
  const timersRef = React.useRef<number[]>([]);

  const discount = Number(receipt.discount ?? 0);
  const deliveryFee = Number(receipt.deliveryFee ?? 0);
  const customer = receipt.customerFullName?.trim() || "Walk-in Customer";
  const storeName = supermarket ? supermarket.name : settings.storeName;
  const storeLocationLine = supermarket
    ? [supermarket.location, supermarket.phone].filter(Boolean).join(" · ")
    : [settings.storeAddress, settings.storePhone]
        .filter(Boolean)
        .join(" · ");
  const paymentStatusText =
    receipt.paymentStatus === "confirmed"
      ? "Confirmed"
      : receipt.paymentStatus === "pending"
        ? "Pending"
        : "Completed";
  const paidBadge =
    receipt.paymentStatus === "pending" ? "Pending" : "Paid";

  React.useEffect(() => {
    const timers = timersRef.current;
    timers.push(window.setTimeout(() => setStage("printing"), 700));
    timers.push(window.setTimeout(() => setStage("complete"), 700 + 1800));
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
      timers.length = 0;
    };
  }, []);

  function handlePrint() {
    if (stage !== "complete") return;
    setStage("printing");
    const timer = window.setTimeout(() => {
      setStage("complete");
      window.print();
    }, 1800);
    timersRef.current.push(timer);
  }

  async function handleShare() {
    if (sharing || stage !== "complete") return;
    setSharing(true);
    try {
      const blob = await createReceiptImageBlob({
        saleId: receipt.saleId,
        controlNumber: receipt.controlNumber,
        storeName,
        storeLocationLine: storeLocationLine || undefined,
        paidBadge,
        paymentMethodLabel: paymentMethodLabel(receipt.paymentMethod),
        paymentStatusText,
        customer,
        customerEmail: receipt.customerEmail,
        dateLabel: formatBusinessDateTime(receipt.createdAt),
        items: receipt.items.map((item) => ({
          name: item.productName,
          quantity: item.quantity,
          priceLabel:
            item.price !== undefined ? formatMoney(item.price) : undefined,
          amountLabel: formatMoney(item.total),
        })),
        subtotalLabel: formatMoney(receipt.subtotal),
        discountLabel: discount > 0 ? formatMoney(discount) : undefined,
        deliveryLabel: deliveryFee > 0 ? formatMoney(deliveryFee) : undefined,
        grandTotalLabel: formatMoney(receipt.grandTotal),
        footerText: settings.receiptFooter?.trim()
          ? settings.receiptFooter
          : "Thank you for shopping with Marketplace!",
      });
      if (!blob) throw new Error("Unable to create the receipt image.");

      const filename = `receipt-${receipt.saleId}.png`;
      const shareText = `${storeName} · Order #${receipt.saleId}\nTotal paid ${formatMoney(receipt.grandTotal)}`;
      const file = new File([blob], filename, { type: "image/png" });

      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `Receipt #${receipt.saleId}`,
          text: shareText,
        });
        toast.success("Receipt image shared.");
        return;
      }

      // No file sharing on this browser: download the image so it can be
      // attached in WhatsApp or any other app.
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(
        "Receipt image downloaded — attach it in WhatsApp or any app to share.",
      );
    } catch (err) {
      // The user closed the native share sheet.
      if (err instanceof Error && err.name === "AbortError") return;
      toast.error(
        err instanceof Error
          ? err.message
          : "Unable to share the receipt image.",
      );
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[780px] space-y-5">
      <PosHeader
        eyebrow="Market POS"
        title={title}
        description={description}
        className="print:hidden"
        actions={
          <>
            <Link href={backHref}>
              <Button size="sm" variant="secondary">
                {backLabel}
              </Button>
            </Link>
            <Button
              size="sm"
              variant="secondary"
              onClick={handlePrint}
              disabled={stage !== "complete"}
            >
              Print
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleShare()}
              disabled={stage !== "complete"}
              isLoading={sharing}
              aria-label="Share receipt image"
            >
              <ShareIcon className="h-3.5 w-3.5" />
              Share
            </Button>
            <Link href={newSaleHref}>
              <Button size="sm">{newSaleLabel}</Button>
            </Link>
          </>
        }
      />

      <ReceiptPrinter.Root stage={stage} feedMotion="stepped" className="mx-auto">
        <ReceiptPrinter.Machine>
          <ReceiptPrinter.Header>
            {supermarket?.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={supermarket.image_url}
                alt=""
                className="h-6 w-6 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FCFAEE]">
                <MarketplaceMark className="h-5 w-auto max-w-[80%]" />
              </span>
            )}
            <Link href={backHref}>
              <Button size="sm" variant="secondary">
                {backLabel}
              </Button>
            </Link>
          </ReceiptPrinter.Header>

          <ReceiptPrinter.Screen>
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{storeName}</p>
                  <p className="text-xs text-white/60">Order #{receipt.saleId}</p>
                </div>
                <strong className="whitespace-nowrap">
                  {formatMoney(receipt.grandTotal)}
                </strong>
              </div>
              <ReceiptPrinter.Status>
                {stage === "complete"
                  ? "Payment received"
                  : stage === "printing"
                    ? "Printing your receipt"
                    : "Confirming payment"}
              </ReceiptPrinter.Status>
            </div>
          </ReceiptPrinter.Screen>
        </ReceiptPrinter.Machine>

        <ReceiptPrinter.Output>
          <ReceiptPrinter.Paper>
            <div className="text-center">
              <p className="text-sm font-bold sm:text-base">Payment received</p>
              <p className="mt-2 inline-block rounded border border-black px-2 py-0.5 text-[10px] font-bold tracking-[0.18em] uppercase">
                {paidBadge}
              </p>
              <p className="mt-3 font-semibold">
                {storeName} · Order #{receipt.saleId}
              </p>
              {storeLocationLine ? (
                <p className="mt-0.5 text-xs text-black">{storeLocationLine}</p>
              ) : null}
            </div>

            <hr className="my-4 border-dashed border-black/30" />

            <dl className="space-y-2 text-[12px] sm:text-[13px]">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-black">Control number</dt>
                <dd className="text-right font-mono font-semibold break-all">
                  {receipt.controlNumber}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-black">Payment</dt>
                <dd className="text-right font-semibold">
                  {paymentMethodLabel(receipt.paymentMethod)}
                  <span className="ml-2 text-xs font-medium text-black">
                    {paymentStatusText}
                  </span>
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-black">Customer</dt>
                <dd className="min-w-0 text-right font-semibold">
                  <span className="block truncate">{customer}</span>
                  {receipt.customerEmail ? (
                    <span className="block truncate text-xs font-normal text-black">
                      {receipt.customerEmail}
                    </span>
                  ) : null}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-black">Date</dt>
                <dd className="text-right font-semibold whitespace-nowrap">
                  {formatBusinessDateTime(receipt.createdAt)}
                </dd>
              </div>
            </dl>

            <hr className="my-4 border-dashed border-black/30" />

            <div className="flex items-center justify-between text-[11px] font-semibold tracking-[0.14em] text-black uppercase">
              <span>Item</span>
              <span>Amount</span>
            </div>

            <div className="mt-2 space-y-2.5">
              {receipt.items.map((item, index) => (
                <div
                  key={`${item.productName}-${index}`}
                  className="flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      <span className="font-bold">×{item.quantity}</span>{" "}
                      {item.productName}
                    </p>
                    {item.price !== undefined ? (
                      <p className="text-[11px] text-black">
                        {formatMoney(item.price)} each
                      </p>
                    ) : null}
                  </div>
                  <p className="shrink-0 font-semibold tabular-nums">
                    {formatMoney(item.total)}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-4 space-y-1.5 border-t border-dashed border-black/30 pt-3 text-[13px]">
              <div className="flex justify-between">
                <span className="text-black">Subtotal</span>
                <span className="tabular-nums">{formatMoney(receipt.subtotal)}</span>
              </div>
              {discount > 0 ? (
                <div className="flex justify-between">
                  <span className="text-black">Discount</span>
                  <span className="tabular-nums">−{formatMoney(discount)}</span>
                </div>
              ) : null}
              {deliveryFee > 0 ? (
                <div className="flex justify-between">
                  <span className="text-black">Delivery</span>
                  <span className="tabular-nums">{formatMoney(deliveryFee)}</span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-black pt-2 text-sm font-bold sm:text-[15px]">
                <span>Total paid</span>
                <span className="tabular-nums">{formatMoney(receipt.grandTotal)}</span>
              </div>
            </div>

            <p className="mt-4 text-center text-[10px] text-black sm:text-[11px]">
              {settings.receiptFooter?.trim()
                ? settings.receiptFooter
                : "Thank you for shopping with Marketplace!"}
            </p>
          </ReceiptPrinter.Paper>
        </ReceiptPrinter.Output>
      </ReceiptPrinter.Root>

      <p className="text-center text-[11px] text-muted print:hidden">
        A permanent copy is available from Sales{" "}
        <ArrowRightIcon className="inline h-3 w-3 align-[-1px]" /> Order #
        {receipt.saleId}.
      </p>
    </div>
  );
}
