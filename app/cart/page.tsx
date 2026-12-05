// Marketplace customer cart page (`/cart`).
//
// Hosts the same premium order ticket rendered in the storefront cart drawer:
// delivery address card, fulfillment (Delivery / PreOrder), items, payment,
// promotion code, totals and confirm-order action. Confirming creates a
// pending Marketplace order that staff confirm / fulfil later.

"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { MarketplaceOrderTicket } from "@/components/storefront/guest-storefront";
import { useGuestBasket } from "@/hooks/useGuestBasket";

export default function CartPage() {
  const basket = useGuestBasket();

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6">
      <PageHeader
        title="Cart"
        description="Delivery address, fulfillment, payment and order summary for your Marketplace basket."
        actions={
          <Link href="/dashboard">
            <Button size="sm" variant="secondary">
              <ArrowLeftIcon className="h-3.5 w-3.5" />
              Back to Shopping
            </Button>
          </Link>
        }
      />

      {basket.count === 0 ? (
        <div className="rounded-[26px] border border-white/[0.07] bg-[#2a2a2e] p-12 text-center shadow-card">
          <h2 className="font-display text-base font-bold text-white">
            Your cart is empty
          </h2>
          <p className="mt-1 text-xs text-muted">
            Add products from Popular Products or walk the 3D Store to build
            your Marketplace order.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link href="/dashboard">
              <Button size="sm">Browse Products</Button>
            </Link>
            <Link href="/3d-store">
              <Button size="sm" variant="secondary">
                Walk 3D Store
              </Button>
            </Link>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-[640px]">
          <MarketplaceOrderTicket
            cart={basket.cart}
            count={basket.count}
            subtotal={basket.subtotal}
            onAdjustItem={(productId, delta) => basket.adjustItem(productId, delta)}
            onClear={basket.clearBasket}
            onOrderSuccess={() => {
              // Basket is cleared after a successful order.
            }}
          />
        </div>
      )}
    </div>
  );
}
