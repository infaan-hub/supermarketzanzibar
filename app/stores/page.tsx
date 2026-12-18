// Store chooser (`/stores`): guests pick a store and sign in on that store's
// own `/login/<id>` page. Moved here from the root landing page.

import type { Metadata } from "next";
import { StorePicker } from "@/components/home/store-picker";

export const metadata: Metadata = {
  title: "Marketplace — Choose your store",
  description:
    "Choose your store to sign in to Marketplace Zanzibar — point of sale, barcode inventory, and sales analytics.",
  alternates: { canonical: "/stores" },
};

export default function StoresPage() {
  return <StorePicker />;
}
