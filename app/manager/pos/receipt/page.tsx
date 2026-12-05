// Manager POS · InStore receipt.
//
// Reads the receipt written by the checkout hook. Opening the page with
// `?id=<saleId>` reprints any historical sale from PostgreSQL.

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonText } from "@/components/ui/skeleton";
import { PosHeader } from "@/components/pos/pos-ui";
import {
  MarketPosReceipt,
  type MarketPosReceiptData,
} from "@/components/pos/market-pos-receipt";
import { readMarketPosReceipt } from "@/hooks/useMarketPosCart";
import { useMySupermarket } from "@/hooks/useMySupermarket";
import { fetchSaleDetail } from "@/lib/api";
import type { SaleDetail } from "@/types/api";

function receiptFromSale(sale: SaleDetail): MarketPosReceiptData {
  const taxable = sale.subtotal - sale.discount;
  const taxRatePercent =
    taxable > 0
      ? Number(((sale.taxAmount / taxable) * 100).toFixed(2))
      : 0;
  const deliveryFee = Math.max(
    0,
    sale.grandTotal - (sale.subtotal - sale.discount + sale.taxAmount),
  );

  return {
    saleId: sale.id,
    controlNumber: sale.payment?.controlNumber ?? "—",
    customerFullName: sale.customerFullName,
    customerEmail: sale.customerEmail,
    subtotal: sale.subtotal,
    discount: sale.discount,
    taxAmount: sale.taxAmount,
    taxRatePercent,
    deliveryFee,
    grandTotal: sale.grandTotal,
    items: sale.items.map((item) => ({
      productName: item.productName,
      quantity: item.quantity,
      price: Number(item.price),
      total: Number(item.lineTotal),
    })),
    paymentMethod: sale.paymentMethod,
    paymentStatus:
      sale.payment?.status ?? (sale.paymentConfirmed ? "confirmed" : "pending"),
    createdAt: sale.createdAt,
  };
}

export default function ManagerPosReceiptPage() {
  const supermarket = useMySupermarket();
  const [receipt, setReceipt] = useState<MarketPosReceiptData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const saleId = new URLSearchParams(window.location.search).get("id");

    if (!saleId) {
      setReceipt(readMarketPosReceipt());
      setLoading(false);
      return;
    }

    setLoading(true);
    fetchSaleDetail(saleId)
      .then((sale) => {
        if (!cancelled) setReceipt(receiptFromSale(sale));
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to load this receipt.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[780px] space-y-4">
        <SkeletonText lines={2} className="w-1/3" />
        <div className="rounded-2xl border border-white/[0.08] bg-[#2a2a2e] p-6">
          <SkeletonText lines={8} />
        </div>
      </div>
    );
  }

  if (!receipt) {
    return (
      <div className="mx-auto w-full max-w-[720px] space-y-5">
        <PosHeader eyebrow="Manager POS" title="Receipt" />
        <EmptyState
          title={error ? "Receipt unavailable" : "No recent receipt"}
          description={
            error ??
            "Confirm an in-store payment first, or open a historical sale to reprint its receipt."
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link href="/manager/pos/camera">
                <Button>Open camera scanner</Button>
              </Link>
              <Link href="/manager/sales">
                <Button variant="secondary">Browse sales</Button>
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <MarketPosReceipt
      receipt={receipt}
      title="In-store receipt"
      description="Payment confirmed. Sold labels no longer appear in the barcode viewer."
      backHref="/manager/pos"
      backLabel="POS home"
      newSaleHref="/manager/pos/camera"
      supermarket={supermarket}
      newSaleLabel="New sale"
    />
  );
}
